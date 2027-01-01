import { rmSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit, Fiber, FileSystem, PlatformError, Stream } from "effect";
import { withDocsWorld } from "#test/support/docs-world.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { faultyFileSystem } from "#test/support/faults.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { reviewBatch, savePending } from "#test/support/review-fixture.ts";
import { Git } from "../../src/services/git.ts";
import { encodeStateFixture } from "#test/support/state-fixture.ts";

const unusedGit = Git.of({
  resolveCommonDirectory: () => Effect.die("Waiting must not discover project registrations."),
  ignoredOrTracked: () => Effect.die("Waiting must not read ignore rules."),
  listWorktrees: () => Effect.die("Waiting must not discover other worktrees."),
});

/** A state directory with project `demo`, and where the reader saves that project's reviews. */
const reviewWorld = Effect.gen(function* () {
  const root = yield* Effect.acquireRelease(
    Effect.promise(async () => realpath(await mkdtemp(join(tmpdir(), "tack-review-wait-")))),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  );
  yield* Effect.promise(() =>
    writeFile(
      join(root, "state.json"),
      encodeStateFixture({
        version: 1,
        data: {
          enabledExtensions: ["docs"],
          projects: [{ name: "demo", gitCommonDirectory: join(root, "git"), roots: [root] }],
        },
      }),
    ),
  );
  const reviews = join(root, "extensions", "docs", "reviews", "demo");
  const waitWith = (
    options: { readonly onStdout?: Effect.Effect<void, PlatformError.PlatformError> },
    ...flags: ReadonlyArray<string>
  ) =>
    runHost({
      ...options,
      args: [
        "--json",
        "--state-dir",
        root,
        "docs",
        "review",
        "wait",
        "--project",
        "demo",
        ...flags,
      ],
      git: unusedGit,
    });
  const wait = (...flags: ReadonlyArray<string>) =>
    waitWith({}, ...flags).pipe(
      Effect.map(({ exit, stdout, stderr }) => ({
        exit,
        stderr,
        envelope: decodeEnvelope(stdout),
      })),
    );
  return { root, reviews, wait, waitWith };
});

/** Until a wait made its folders and, a moment later, watches them. */
const untilFolder = async (reviews: string, folder: string) => {
  while ((await readdir(reviews).catch((): string[] => [])).includes(folder) === false)
    await new Promise((resolve) => setTimeout(resolve, 5));
  await new Promise((resolve) => setTimeout(resolve, 100));
};

const brokenPipe = PlatformError.systemError({
  _tag: "WriteZero",
  module: "Stdio",
  method: "stdout",
});

const names = (directory: string) =>
  Effect.promise(async () => (await readdir(directory)).toSorted());

describe("tack docs review wait", () => {
  it.live("hands over the oldest pending review, and dates its receipt", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const oldest = reviewBatch({
        questions: [
          {
            number: "1",
            id: "name",
            title: "Its name?",
            context: "It shows in `--help`.",
            multiple: false,
            options: [
              { letter: "a", value: "wait", label: "wait", recommended: true, selected: true },
              { letter: "b", value: "next", label: "next", recommended: false, selected: false },
            ],
            answered: true,
            comment: "",
          },
        ],
      });
      const newest = reviewBatch({ id: "20261203T000000Z-bbbbbb" });
      yield* Effect.promise(async () => {
        await savePending(reviews, newest);
        await savePending(reviews, oldest);
        const sent = new Date("2026-12-02T00:26:55Z");
        await utimes(join(reviews, "pending", `${oldest.id}.json`), sent, sent);
      });
      const before = Date.now();
      const { exit, envelope, stderr } = yield* wait();
      expect(Exit.isSuccess(exit)).toBe(true);
      expect(stderr).toBe("");
      expect(envelope).toMatchObject({
        command: "docs review wait",
        classification: "success",
        applied: {
          kind: "docs-review-delivery",
          status: "received",
          project: "demo",
          batch: oldest,
        },
      });
      expect(yield* names(join(reviews, "pending"))).toEqual([`${newest.id}.json`]);
      expect(yield* names(join(reviews, "received"))).toEqual([`${oldest.id}.json`]);
      const received = yield* Effect.promise(() =>
        stat(join(reviews, "received", `${oldest.id}.json`)),
      );
      expect(received.mtimeMs).toBeGreaterThan(before - 5_000);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("returns a review that arrives while it waits", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const batch = reviewBatch();
      const waiting = yield* wait("--timeout", "20").pipe(Effect.forkChild);
      yield* Effect.promise(async () => {
        await untilFolder(reviews, "received");
        await savePending(reviews, batch);
      });
      const { envelope } = yield* Fiber.join(waiting);
      expect(envelope).toMatchObject({ applied: { status: "received", batch: { id: batch.id } } });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("times out without a review, as a success that keeps the folder private", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const { exit, envelope } = yield* wait("--timeout", "1");
      expect(Exit.isSuccess(exit)).toBe(true);
      expect(envelope).toMatchObject({
        classification: "success",
        applied: { kind: "docs-review-delivery", status: "timed-out", project: "demo" },
      });
      expect(envelope.applied).not.toHaveProperty("batch");
      const pending = yield* Effect.promise(() => stat(join(reviews, "pending")));
      expect(pending.mode & 0o777).toBe(0o700);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live.each([
    ["its absolute path", (page: string) => page],
    ["the end of its path", () => "docs/plan.mdx"],
    ["the end of its path, with a dot", () => "./plan.mdx"],
    ["its name", () => "plan.mdx"],
  ] as const)("waits for one page, named by %s, and leaves the others", ([, name]) =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const page = "/Users/ada/plans/docs/plan.mdx";
      const other = reviewBatch({
        page: { path: "/Users/ada/plans/docs/other-plan.mdx", title: "Other", route: "/other" },
      });
      const wanted = reviewBatch({ id: "20261203T000000Z-bbbbbb" });
      yield* Effect.promise(async () => {
        await savePending(reviews, other);
        await savePending(reviews, wanted);
      });
      const { envelope } = yield* wait("--page", name(page), "--timeout", "5");
      expect(envelope).toMatchObject({ applied: { batch: { id: wanted.id } } });
      expect(yield* names(join(reviews, "pending"))).toEqual([`${other.id}.json`]);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("finds a page named through the link a project mounts its docs with", () =>
    Effect.gen(function* () {
      const { root, reviews, wait } = yield* reviewWorld;
      const page = join(root, "source", "plan.mdx");
      const batch = reviewBatch({ page: { path: page, title: "Plan", route: "/plan" } });
      yield* Effect.promise(async () => {
        await mkdir(join(root, "source"));
        await writeFile(page, "# Plan\n");
        await symlink(join(root, "source"), join(root, "mount"));
        await savePending(reviews, batch);
      });
      const { envelope } = yield* wait("--page", join(root, "mount", "plan.mdx"), "--timeout", "5");
      expect(envelope).toMatchObject({ applied: { batch: { id: batch.id } } });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("gives one review to one of two waiting agents", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      yield* Effect.promise(() => savePending(reviews, reviewBatch()));
      const both = yield* Effect.all([wait("--timeout", "1"), wait("--timeout", "1")], {
        concurrency: 2,
      });
      expect(both.map(({ envelope }) => envelope.applied)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ status: "received" }),
          expect.objectContaining({ status: "timed-out" }),
        ]),
      );
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("gives a review that arrives to one of two waiting agents", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const waiting = yield* Effect.all([wait("--timeout", "3"), wait("--timeout", "3")], {
        concurrency: 2,
      }).pipe(Effect.forkChild);
      yield* Effect.promise(async () => {
        await untilFolder(reviews, "received");
        await savePending(reviews, reviewBatch());
      });
      expect((yield* Fiber.join(waiting)).map(({ envelope }) => envelope.applied)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ status: "received" }),
          expect.objectContaining({ status: "timed-out" }),
        ]),
      );
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("keeps a review pending when its output does not reach the caller", () =>
    Effect.gen(function* () {
      const { reviews, wait, waitWith } = yield* reviewWorld;
      const batch = reviewBatch();
      yield* Effect.promise(() => savePending(reviews, batch));
      const failed = yield* waitWith({ onStdout: Effect.fail(brokenPipe) }, "--timeout", "5");
      expect(Exit.isFailure(failed.exit)).toBe(true);
      expect(yield* names(join(reviews, "pending"))).toEqual([`${batch.id}.json`]);
      expect(yield* names(join(reviews, "claimed"))).toEqual([]);
      const { envelope } = yield* wait("--timeout", "5");
      expect(envelope).toMatchObject({ applied: { batch: { id: batch.id } } });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("keeps a review pending when it is interrupted before its output", () =>
    Effect.gen(function* () {
      const { reviews, waitWith } = yield* reviewWorld;
      const batch = reviewBatch();
      const waiting = yield* waitWith({}, "--timeout", "20").pipe(Effect.forkChild);
      yield* Effect.promise(async () => {
        await untilFolder(reviews, "received");
        await savePending(reviews, batch);
        while ((await readdir(join(reviews, "pending"))).length > 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
      });
      yield* Fiber.interrupt(waiting);
      // Whether the interruption came before or after the output, the review is in one place.
      const places = yield* Effect.forEach(["pending", "claimed", "received"], (folder) =>
        names(join(reviews, folder)),
      );
      expect(places.flat()).toEqual([`${batch.id}.json`]);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("puts back what a killed command claimed, and leaves what a running one did", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const killed = reviewBatch();
      const held = `20261203T000000000Z-bbbbbb.json.${process.pid}`;
      yield* Effect.promise(async () => {
        await mkdir(join(reviews, "claimed"), { recursive: true });
        await writeFile(join(reviews, "claimed", held), "{}");
        await writeFile(join(reviews, "claimed", "20261203T000000000Z-cccccc.json.1"), "{}");
        await writeFile(join(reviews, "claimed", "notes.txt"), "mine");
        await savePending(reviews, killed);
        await rename(
          join(reviews, "pending", `${killed.id}.json`),
          // No process of macOS or Linux has a number this high.
          join(reviews, "claimed", `${killed.id}.json.4194000000`),
        );
      });
      const { envelope } = yield* wait("--timeout", "5");
      expect(envelope).toMatchObject({ applied: { batch: { id: killed.id } } });
      expect(yield* names(join(reviews, "claimed"))).toEqual([
        held,
        "20261203T000000000Z-cccccc.json.1",
        "notes.txt",
      ]);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("finds a review after its folders are removed while it waits", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const batch = reviewBatch();
      const waiting = yield* wait("--timeout", "20").pipe(Effect.forkChild);
      yield* Effect.promise(async () => {
        await untilFolder(reviews, "received");
        await rm(reviews, { recursive: true });
        await savePending(reviews, batch);
      });
      const { envelope } = yield* Fiber.join(waiting);
      expect(envelope).toMatchObject({ applied: { status: "received", batch: { id: batch.id } } });
      expect(yield* names(join(reviews, "received"))).toEqual([`${batch.id}.json`]);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live.each([
    ["the listing of the pending reviews", "readDirectory", ""],
    ["the claim of a review", "rename", "claimed"],
  ] as const)("looks again when its folders are removed at %s", ([, method, removed]) =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const batch = reviewBatch();
      const live = yield* FileSystem.FileSystem;
      let removals = 0;
      // Another process removes the folder just before the first call that needs it, so the real call
      // fails; the reader then saves the review again.
      const removedBefore = <A>(call: Effect.Effect<A, PlatformError.PlatformError>) =>
        Effect.suspend(() => {
          if (removals > 0) return call;
          removals += 1;
          rmSync(join(reviews, removed), { recursive: true });
          return call.pipe(
            Effect.tapError(() => Effect.promise(() => savePending(reviews, batch))),
          );
        });
      const fileSystem: FileSystem.FileSystem = {
        ...live,
        ...(method === "rename"
          ? { rename: (from, to) => removedBefore(live.rename(from, to)) }
          : {
              readDirectory: (path, options) =>
                path === join(reviews, "pending")
                  ? removedBefore(live.readDirectory(path, options))
                  : live.readDirectory(path, options),
            }),
      };
      if (method === "rename") yield* Effect.promise(() => savePending(reviews, batch));
      const { envelope } = yield* wait("--timeout", "15").pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
      );
      expect(removals).toBe(1);
      expect(envelope).toMatchObject({ applied: { status: "received", batch: { id: batch.id } } });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live.each([
    ["no page", "gone.mdx", 'No page of this project is named "gone.mdx"'],
    ["no page by an absolute path", "/Users/ada/gone.mdx", "No page of this project is named"],
    ["nothing", "", "No page of this project is named"],
    [
      "several pages",
      "plan.mdx",
      '"plan.mdx" names 2 pages. Name one by its file: /Users/ada/a/plan.mdx, /Users/ada/b/plan.mdx.',
    ],
  ] as const)("refuses a page that names %s", ([, page, message]) =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      yield* Effect.promise(async () => {
        await savePending(
          reviews,
          reviewBatch({ page: { path: "/Users/ada/a/plan.mdx", title: "A", route: "/a" } }),
        );
        await savePending(
          reviews,
          reviewBatch({
            id: "20261203T000000000Z-bbbbbb",
            page: { path: "/Users/ada/b/plan.mdx", title: "B", route: "/b" },
          }),
        );
      });
      const { envelope } = yield* wait("--page", page, "--timeout", "5");
      expect(envelope).toMatchObject({
        classification: "invalid-configuration",
        diagnostics: [{ code: "docs-review-page", message: expect.stringContaining(message) }],
      });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live(
    "finds a page of the project's docs by the end of its path, before any review of it",
    () =>
      withDocsWorld(({ root, source }) =>
        Effect.gen(function* () {
          const run = (...args: ReadonlyArray<string>) =>
            runHost({
              args: ["--json", ...args],
              git: unusedGit,
              env: { TACK_STATE_DIR: join(root, "state") },
            });
          yield* run("docs", "attach", "handbook", "--project", "demo");
          const wait = (page: string, ...flags: ReadonlyArray<string>) =>
            run(
              "docs",
              "review",
              "wait",
              "--project",
              "demo",
              "--page",
              page,
              "--timeout",
              "1",
              ...flags,
            ).pipe(Effect.map(({ stdout }) => decodeEnvelope(stdout)));
          expect(yield* wait("knowledge/hello.md")).toMatchObject({
            applied: { status: "timed-out" },
          });
          expect(yield* wait("missing.md")).toMatchObject({
            diagnostics: [{ code: "docs-review-page" }],
          });
          // A page named by its file is that page, not another whose path ends the same.
          const knowledge = join(source, "knowledge");
          const reviews = join(root, "state", "extensions", "docs", "reviews", "demo");
          const archived = reviewBatch({
            page: { path: join(knowledge, "archive", "hello.md"), title: "Old", route: "/old" },
          });
          yield* Effect.promise(async () => {
            await mkdir(join(knowledge, "archive"));
            await writeFile(archived.page.path, "# Old\n");
            await savePending(reviews, archived);
          });
          for (const answer of [
            yield* wait(join(knowledge, "hello.md")),
            yield* wait("hello.md", "--cwd", knowledge),
          ])
            expect(answer).toMatchObject({ applied: { status: "timed-out", timeout: 1 } });
          expect(yield* wait("hello.md")).toMatchObject({
            diagnostics: [
              { code: "docs-review-page", message: expect.stringContaining("2 pages") },
            ],
          });
          expect(yield* names(join(reviews, "pending"))).toEqual([`${archived.id}.json`]);
          yield* Effect.promise(() => rm(join(knowledge, "archive"), { recursive: true }));
          yield* Effect.promise(() => rm(join(reviews, "pending"), { recursive: true }));
          // A file of the project that is not one of its pages is no page, and neither is a folder.
          yield* Effect.promise(async () => {
            await writeFile(join(root, "project-a", "README.md"), "# Mine\n");
            await writeFile(join(root, "project-a", "hello.md"), "# Not the page\n");
            await writeFile(join(source, "knowledge", "broken.md"), "---\ntitle: [\n---\n");
          });
          const from = join(root, "project-a");
          for (const page of ["README.md", "knowledge", join(from, "README.md"), source])
            expect(yield* wait(page, "--cwd", from)).toMatchObject({
              diagnostics: [{ code: "docs-review-page" }],
            });
          // The end of a page's path names it, whatever else is called so here.
          expect(yield* wait("hello.md", "--cwd", from)).toMatchObject({
            applied: { status: "timed-out", cwd: from },
            next: [
              `tack docs review wait --project demo --cwd ${from} --page hello.md --timeout 1`,
            ],
          });
          // A page that cannot be read right now is still the page its agent waits for.
          expect(yield* wait("knowledge/broken.md")).toMatchObject({
            applied: { status: "timed-out" },
          });
          // Docs that are gone hold no page.
          yield* Effect.promise(() => rm(knowledge, { recursive: true }));
          expect(yield* wait("knowledge/hello.md")).toMatchObject({
            diagnostics: [{ code: "docs-review-page" }],
          });
        }),
      ).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("receives a review where the folder cannot be watched", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const live = yield* FileSystem.FileSystem;
      const batch = reviewBatch();
      yield* Effect.promise(() => savePending(reviews, batch));
      const { envelope } = yield* wait("--timeout", "20").pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...live,
          watch: () => Stream.die(new Error("ENOSPC")),
        }),
      );
      expect(envelope).toMatchObject({ applied: { batch: { id: batch.id } } });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("goes on to the next review when another agent claims one first", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const taken = reviewBatch();
      const next = reviewBatch({ id: "20261203T000000000Z-bbbbbb" });
      yield* Effect.promise(async () => {
        await savePending(reviews, taken);
        await savePending(reviews, next);
      });
      const pending = join(reviews, "pending", `${taken.id}.json`);
      const fileSystem = yield* faultyFileSystem({
        rename: (from) => {
          if (from !== pending) return undefined;
          // The other agent's rename, just before this one.
          rmSync(pending);
          return PlatformError.systemError({
            _tag: "NotFound",
            module: "FileSystem",
            method: "rename",
            pathOrDescriptor: from,
          });
        },
      });
      const { envelope } = yield* wait("--timeout", "5").pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
      );
      expect(envelope).toMatchObject({ applied: { status: "received", batch: { id: next.id } } });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("passes over a file another agent took between the listing and the read", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      yield* Effect.promise(async () => {
        await savePending(reviews, reviewBatch());
        await writeFile(join(reviews, "pending", "unreadable.json"), "{}");
      });
      const fileSystem = yield* faultyFileSystem({
        readFileString: (path) =>
          path.endsWith(`${reviewBatch().id}.json`)
            ? PlatformError.systemError({
                _tag: "NotFound",
                module: "FileSystem",
                method: "readFileString",
                pathOrDescriptor: path,
              })
            : undefined,
      });
      const { envelope } = yield* wait(
        "--page",
        "/Users/ada/plans/docs/plan.mdx",
        "--timeout",
        "1",
      ).pipe(Effect.provideService(FileSystem.FileSystem, fileSystem));
      expect(envelope).toMatchObject({ diagnostics: [{ code: "docs-review-page" }] });
      const any = yield* wait("--timeout", "1").pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
      );
      expect(any.envelope).toMatchObject({
        applied: { status: "timed-out" },
        diagnostics: [{ message: expect.stringContaining("unreadable.json") }],
      });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("leaves the review of a project whose name differs only in case", () =>
    Effect.gen(function* () {
      const { root, reviews, wait } = yield* reviewWorld;
      yield* Effect.promise(() =>
        savePending(reviews, reviewBatch({ project: { name: "Demo", root } })),
      );
      const { envelope } = yield* wait("--timeout", "1");
      expect(envelope).toMatchObject({ applied: { status: "timed-out" } });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("hands over the readable reviews past those it cannot read, and says which", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const batch = reviewBatch({ id: "20261203T000000000Z-bbbbbb" });
      const file = (name: string) => join(reviews, "pending", name);
      yield* Effect.promise(async () => {
        await mkdir(file("0.json"), { recursive: true });
        await writeFile(file("1.json"), "{}");
        await writeFile(file("2.json"), JSON.stringify({ ...reviewBatch(), version: 2 }));
        await savePending(reviews, batch);
      });
      const { exit, envelope } = yield* wait("--timeout", "5");
      expect(Exit.isSuccess(exit)).toBe(true);
      expect(envelope).toMatchObject({
        classification: "success",
        applied: { batch: { id: batch.id } },
        diagnostics: ["0.json", "1.json", "2.json"].map((name) => ({
          code: "docs-review-unreadable",
          severity: "warning",
          message: expect.stringContaining(file(name)),
        })),
      });
      expect(yield* names(join(reviews, "pending"))).toEqual(["0.json", "1.json", "2.json"]);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("fails when the review folder cannot be made", () =>
    Effect.gen(function* () {
      const { root, wait } = yield* reviewWorld;
      yield* Effect.promise(async () => {
        await mkdir(join(root, "extensions", "docs"), { recursive: true });
        await writeFile(join(root, "extensions", "docs", "reviews"), "a file");
      });
      const { envelope } = yield* wait("--timeout", "5");
      expect(envelope).toMatchObject({
        classification: "domain",
        diagnostics: [{ code: "docs-review-folder" }],
      });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("fails when a review cannot be claimed, and leaves it", () =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const batch = reviewBatch();
      yield* Effect.promise(async () => {
        await savePending(reviews, batch);
        await mkdir(join(reviews, "claimed"), { mode: 0o500 });
      });
      const { envelope } = yield* wait("--timeout", "5");
      yield* Effect.promise(() => chmod(join(reviews, "claimed"), 0o700));
      expect(envelope).toMatchObject({
        classification: "domain",
        diagnostics: [{ code: "docs-review-folder" }],
      });
      expect(yield* names(join(reviews, "pending"))).toEqual([`${batch.id}.json`]);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );
});
