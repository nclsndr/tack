import {
  DocsHost,
  extensionDirectory,
  type ReviewBatch,
  ReviewBatchSchema,
  type StateHandle,
} from "@tackup/definitions";
import {
  Clock,
  Duration,
  Effect,
  Exit,
  FileSystem,
  Option,
  type PlatformError,
  Queue,
  Schema,
  Stream,
} from "effect";
import type { ReaderProjectInput } from "@tackup/docs/search-core";
import { DocsError } from "../docs-error.ts";
import { type DocsSelector, resolveProjectDocs } from "../docs-selection.ts";
import { ReaderCorpus } from "../services/reader-corpus.ts";
import { posixPath } from "./posix-path.ts";

/**
 * Where the reader saves a project's reviews, inside the docs extension's folder of the state directory: `pending/` until an
 * agent receives a batch, `received/` after. It is keyed by the project's name, not by checkout,
 * so an agent in another worktree of the project receives the reviews too.
 */
export const reviewDirectory = (stateDirectory: string, projectName: string) =>
  posixPath.join(extensionDirectory(stateDirectory, "docs"), "reviews", projectName);

/** What a wait asks for: the project, and optionally one page and a deadline. */
type ReviewWaitRequest = DocsSelector & {
  /** The page's file, also through a mount, or the end of its path. */
  readonly page?: string;
  readonly timeoutSeconds?: number;
};

const decodeBatch = Schema.decodeUnknownEffect(Schema.fromJsonString(ReviewBatchSchema));

/** Whether a failure of the file system is that the file is not there. */
const isMissing = (error: PlatformError.PlatformError) => error.reason._tag === "NotFound";

/** How often a wait looks into the folder by itself, in case the file system reports no change. */
const lookAgainEvery = Duration.seconds(5);

/** The name a command gives a review it claims: the review's file, then its own process. */
const claimedName = /^(.+\.json)\.(\d+)$/;

const isRunning = (processId: number) =>
  Effect.sync(() => {
    try {
      process.kill(processId, 0);
      return true;
    } catch (error) {
      // A process of another user is there, though this one may not signal it.
      return error instanceof Error && "code" in error && error.code === "EPERM";
    }
  });

/** Every page of the project's docs, also one that cannot be read right now. */
const pagesOf = Effect.fnUntraced(function* (input: ReaderProjectInput) {
  const { documents, issues } = yield* (yield* ReaderCorpus).loadProject(input);
  return [...documents, ...issues].flatMap(({ path }) => (path === undefined ? [] : [path]));
});

/**
 * The page a wait names, as the path its reviews carry, among `pages`: the project's docs and the
 * pages with a pending review. It is a page's file, also through a mount, or the end of one page's
 * path; a name for none or for several pages is refused.
 */
const pageNamed = Effect.fnUntraced(function* (
  named: string,
  cwd: string,
  pages: ReadonlyArray<string>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const full = posixPath.resolve(cwd, named);
  const file = yield* fileSystem.realPath(full).pipe(Effect.orElseSucceed(() => full));
  const suffix = `/${named.replace(/^(?:\.\/)+/, "")}`;
  const exact = pages.filter((page) => page === full || page === file);
  const found =
    named === ""
      ? []
      : exact.length > 0 || posixPath.isAbsolute(named) === true
        ? exact
        : pages.filter((page) => page.endsWith(suffix));
  const [page] = found;
  if (page !== undefined && found.length === 1) return page;
  return yield* new DocsError({
    code: "docs-review-page",
    message:
      page === undefined
        ? `No page of this project is named "${named}". Name the page's file.`
        : `"${named}" names ${found.length} pages. Name one by its file: ${found.toSorted().join(", ")}.`,
  });
});

/**
 * Waits for the oldest review of the project that no agent received and answers it, or none once the
 * deadline passed, with the pending files it could not read. A review sent while nothing waited is
 * answered at once. When two agents wait, one of them receives a review: claiming it is one rename.
 *
 * The claim lives as long as the surrounding scope: it becomes a receipt when the scope succeeds,
 * and goes back to the pending ones when it does not, so a review whose output failed is not lost. A
 * claim left by a process that was killed goes back on the next wait.
 */
export const waitForReview = Effect.fn("docs.waitForReview")(
  function* (state: StateHandle, request: ReviewWaitRequest) {
    const fileSystem = yield* FileSystem.FileSystem;
    const host = yield* DocsHost;
    const input = yield* resolveProjectDocs(state, request);
    const { project } = input;
    const directory = reviewDirectory(yield* host.stateDirectory(state), project.name);
    const pending = posixPath.join(directory, "pending");
    const claimed = posixPath.join(directory, "claimed");
    const received = posixPath.join(directory, "received");
    const unreadable = new Set<string>();

    const prepare = Effect.forEach(
      [pending, claimed, received],
      (folder) => fileSystem.makeDirectory(folder, { recursive: true, mode: 0o700 }),
      { discard: true },
    );
    const pendingNames = fileSystem
      .readDirectory(pending)
      .pipe(Effect.map((names) => names.filter((name) => name.endsWith(".json")).toSorted()));

    /** The batch of one pending file; none when it is gone, and none, noted, when it cannot be read. */
    const read = (name: string) =>
      fileSystem.readFileString(posixPath.join(pending, name)).pipe(
        Effect.flatMap(decodeBatch),
        Effect.map(Option.some),
        Effect.catch((error) => {
          if (error._tag !== "PlatformError" || isMissing(error) === false)
            unreadable.add(posixPath.join(pending, name));
          return Effect.succeed(Option.none<ReviewBatch>());
        }),
      );

    /** Claims one pending file for the scope; false when another agent took it first. */
    const claim = Effect.fnUntraced(function* (name: string) {
      const path = posixPath.join(pending, name);
      const mine = posixPath.join(claimed, `${name}.${process.pid}`);
      const now = new Date(yield* Clock.currentTimeMillis);
      return yield* Effect.acquireRelease(
        fileSystem.rename(path, mine).pipe(
          // The stamp dates the receipt: the reader removes a batch received long ago.
          Effect.andThen(fileSystem.utimes(mine, now, now)),
          Effect.as(true),
          Effect.catch((error) =>
            fileSystem
              .exists(path)
              .pipe(
                Effect.flatMap((there) =>
                  there === false && isMissing(error) ? Effect.succeed(false) : Effect.fail(error),
                ),
              ),
          ),
        ),
        (isMine, exit) =>
          isMine === false
            ? Effect.void
            : Effect.ignore(
                fileSystem.rename(
                  mine,
                  Exit.isSuccess(exit) === true ? posixPath.join(received, name) : path,
                ),
              ),
      );
    });

    /** Puts back the claims of processes that are gone. */
    const putBack = fileSystem.readDirectory(claimed).pipe(
      Effect.flatMap(
        Effect.forEach((name) => {
          const [, file, processId] = claimedName.exec(name) ?? [];
          return file === undefined
            ? Effect.void
            : isRunning(Number(processId)).pipe(
                Effect.flatMap((running) =>
                  running === true
                    ? Effect.void
                    : Effect.ignore(
                        fileSystem.rename(
                          posixPath.join(claimed, name),
                          posixPath.join(pending, file),
                        ),
                      ),
                ),
              );
        }),
      ),
    );

    yield* prepare;
    yield* putBack;
    const named = request.page;
    const page =
      named === undefined
        ? undefined
        : yield* pageNamed(named, request.cwd ?? ".", [
            ...new Set([
              ...(yield* Effect.forEach(yield* pendingNames, read)).flatMap((batch) =>
                Option.isSome(batch) === true ? [batch.value.page.path] : [],
              ),
              ...(yield* pagesOf(input)),
            ]),
          ]);
    const wanted = (batch: ReviewBatch) =>
      batch.project.name === project.name && (page === undefined || batch.page.path === page);

    /** The oldest pending batch, claimed; none when there is none. */
    const next = Effect.gen(function* () {
      yield* prepare;
      yield* putBack;
      return yield* Stream.fromIterable(yield* pendingNames).pipe(
        Stream.mapEffect((name) =>
          read(name).pipe(
            Effect.flatMap((batch) =>
              Option.isSome(batch) === true && wanted(batch.value) === true
                ? claim(name).pipe(Effect.map((mine) => (mine === true ? batch : Option.none())))
                : Effect.succeed(Option.none<ReviewBatch>()),
            ),
          ),
        ),
        Stream.filter(Option.isSome),
        Stream.runHead,
        Effect.map(Option.flatten),
      );
    }).pipe(
      // Another process may remove the folders during a look: the next look makes them again.
      Effect.catchTag("PlatformError", (error) =>
        isMissing(error) === true ? Effect.succeed(Option.none<ReviewBatch>()) : Effect.fail(error),
      ),
    );

    const arrival = Effect.gen(function* () {
      const ready = yield* Queue.sliding<void>(1);
      // The folder is watched before it is first listed, so no review falls between the two. Where it
      // cannot be watched, or the folder is replaced, the regular look finds the review a little later.
      const changes = fileSystem
        .watch(pending, { onReady: () => Queue.offerUnsafe(ready, undefined) })
        .pipe(Stream.catchCause(() => Stream.empty));
      const looks = Stream.fromQueue(ready).pipe(
        Stream.merge(changes),
        Stream.merge(Stream.tick(lookAgainEvery)),
        Stream.map(() => false),
      );
      // The deadline is one more event, not an interruption: a review being claimed is never dropped.
      const deadline =
        request.timeoutSeconds === undefined
          ? Stream.empty
          : Stream.fromEffect(Effect.sleep(Duration.seconds(request.timeoutSeconds))).pipe(
              Stream.map(() => true),
            );
      return yield* Stream.merge(looks, deadline).pipe(
        Stream.mapEffect((last) => next.pipe(Effect.map((batch) => ({ last, batch })))),
        Stream.filter(({ last, batch }) => last === true || Option.isSome(batch)),
        Stream.runHead,
        Effect.map(Option.flatMap(({ batch }) => batch)),
      );
    });
    const batch = yield* arrival;
    return { project: project.name, batch, unreadable: [...unreadable].toSorted() };
  },
  (effect) =>
    effect.pipe(
      Effect.catchTag("PlatformError", (error) =>
        Effect.fail(
          new DocsError({
            code: "docs-review-folder",
            message: `The folder of this project's reviews cannot be used: ${error.message}`,
          }),
        ),
      ),
    ),
);
