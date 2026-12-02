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
  FileSystem,
  Option,
  type PlatformError,
  Queue,
  Schema,
  Stream,
} from "effect";
import { DocsError } from "../docs-error.ts";
import { type DocsSelector, resolveProjectDocs } from "../docs-selection.ts";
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

/**
 * Waits for the oldest review of the project that no agent received, marks it received, and answers
 * it, or none once the deadline passed. A review sent while nothing waited is answered at
 * once. When two agents wait, one of them receives a review: claiming it is one rename.
 */
export const waitForReview = Effect.fn("docs.waitForReview")(function* (
  state: StateHandle,
  request: ReviewWaitRequest,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const host = yield* DocsHost;
  const { project } = yield* resolveProjectDocs(state, request);
  const directory = reviewDirectory(yield* host.stateDirectory(state), project.name);
  const pending = posixPath.join(directory, "pending");
  const received = posixPath.join(directory, "received");
  const named = request.page;
  const pageFile =
    named === undefined
      ? named
      : yield* fileSystem.realPath(named).pipe(Effect.orElseSucceed(() => named));
  const suffix = named === undefined ? "" : `/${named.replace(/^\.?\//, "")}`;
  const wanted = (batch: ReviewBatch) =>
    named === undefined || batch.page.path === pageFile || batch.page.path.endsWith(suffix);

  /** The batch of one pending file, unless it is for another page or another agent took it. */
  const take = Effect.fnUntraced(function* (name: string) {
    const path = posixPath.join(pending, name);
    const batch = yield* fileSystem.readFileString(path).pipe(
      Effect.flatMap((text) =>
        decodeBatch(text).pipe(
          Effect.mapError(
            () =>
              new DocsError({
                code: "docs-review-unreadable",
                message: `${path} is not a review this Tack can read: another Tack version wrote it, or it changed. Move it away, or upgrade Tack, then wait again.`,
              }),
          ),
        ),
      ),
    );
    if (wanted(batch) === false) return Option.none<ReviewBatch>();
    const now = new Date(yield* Clock.currentTimeMillis);
    // The stamp dates the receipt: the reader removes a batch received long ago.
    yield* fileSystem.utimes(path, now, now);
    yield* fileSystem.rename(path, posixPath.join(received, name));
    return Option.some(batch);
  });

  /** The oldest pending batch, taken; none when there is none. */
  const next = Effect.gen(function* () {
    const pendingNames = (yield* fileSystem.readDirectory(pending)).filter((name) =>
      name.endsWith(".json"),
    );
    return yield* Stream.fromIterable(pendingNames.toSorted()).pipe(
      Stream.mapEffect((name) =>
        take(name).pipe(
          // Another agent took it between the listing and the claim.
          Effect.catchTag("PlatformError", (error) =>
            isMissing(error) ? Effect.succeed(Option.none<ReviewBatch>()) : Effect.fail(error),
          ),
        ),
      ),
      Stream.filter(Option.isSome),
      Stream.runHead,
      Effect.map(Option.flatten),
    );
  });

  const arrival = Effect.gen(function* () {
    for (const folder of [pending, received])
      yield* fileSystem.makeDirectory(folder, { recursive: true, mode: 0o700 });
    const ready = yield* Queue.sliding<void>(1);
    // The folder is watched before it is first listed, so no review falls between the two. The
    // deadline is one more event, not an interruption: a review being claimed is never dropped.
    const looks = Stream.fromQueue(ready).pipe(
      Stream.merge(
        fileSystem.watch(pending, { onReady: () => Queue.offerUnsafe(ready, undefined) }),
      ),
      Stream.map(() => false),
    );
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
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(
        new DocsError({
          code: "docs-review-folder",
          message: `The review folder ${directory} cannot be used: ${error.message}`,
        }),
      ),
    ),
  );
  const batch = yield* arrival;
  return { project: project.name, batch };
});
