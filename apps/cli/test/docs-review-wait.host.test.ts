import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit, Fiber } from "effect";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { reviewBatch, savePending } from "#test/support/review-fixture.ts";
import { Git } from "../src/services/git.ts";
import { encodeStateFixture } from "#test/support/state-fixture.ts";

const unusedGit = Git.of({
  resolveCommonDirectory: () => Effect.die("Waiting must not discover project registrations."),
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
  const reviews = join(root, "reviews", "demo");
  const wait = (...flags: ReadonlyArray<string>) =>
    runHost({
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
    }).pipe(
      Effect.map(({ exit, stdout, stderr }) => ({
        exit,
        stderr,
        envelope: decodeEnvelope(stdout),
      })),
    );
  return { root, reviews, wait };
});

const names = (directory: string) => Effect.promise(() => readdir(directory));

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
        // The command makes the folder it watches; the review is sent once it exists.
        while ((await readdir(reviews).catch((): string[] => [])).includes("pending") === false)
          await new Promise((resolve) => setTimeout(resolve, 5));
        await new Promise((resolve) => setTimeout(resolve, 100));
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

  it.live.each([
    ["is not a review", "{}"],
    ["was written by a newer Tack", JSON.stringify({ ...reviewBatch(), version: 2 })],
  ] as const)("refuses a pending file that %s, names it and leaves it", ([, contents]) =>
    Effect.gen(function* () {
      const { reviews, wait } = yield* reviewWorld;
      const file = join(reviews, "pending", "20261202T002655Z-aaaaaa.json");
      yield* Effect.promise(async () => {
        await mkdir(join(reviews, "pending"), { recursive: true });
        await writeFile(file, contents);
      });
      const { envelope } = yield* wait("--timeout", "5");
      expect(envelope).toMatchObject({
        classification: "domain",
        diagnostics: [
          {
            code: "docs-review-unreadable",
            message: expect.stringContaining(file),
          },
        ],
      });
      expect(yield* names(join(reviews, "pending"))).toEqual(["20261202T002655Z-aaaaaa.json"]);
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );

  it.live("fails when the review folder cannot be made", () =>
    Effect.gen(function* () {
      const { root, wait } = yield* reviewWorld;
      yield* Effect.promise(() => writeFile(join(root, "reviews"), "a file"));
      const { envelope } = yield* wait("--timeout", "5");
      expect(envelope).toMatchObject({
        classification: "domain",
        diagnostics: [{ code: "docs-review-folder" }],
      });
    }).pipe(Effect.scoped, Effect.provide(LiveTestLayer)),
  );
});
