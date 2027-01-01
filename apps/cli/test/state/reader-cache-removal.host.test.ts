import { expect, it } from "@effect/vitest";
import {
  readerCacheDirectory,
  readerCacheDropped,
  readerCacheLock,
  readerCachesDirectory,
} from "@tackup/definitions";
import { holdReaderCache } from "@tackup/extension-docs/reader/reader-cache";
import { Effect, Exit, FileSystem, Scope } from "effect";
import { removeReaderCaches } from "../../src/features/removal/reader-caches.ts";
import {
  decodeEnvelope,
  expectPartial,
  expectRegisteredWithoutAdapters,
  expectSuccess,
} from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { faultyFileSystem, platformTestError } from "#test/support/faults.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { write } from "#test/support/source-tree.ts";
import {
  flat,
  hostTack,
  humanTack,
  type TackWorld,
  withTackWorld,
} from "#test/support/tack-world.ts";

const remove = ["project", "remove", "workspace"];
const reset = ["state", "reset"];
const retry = ["state", "clean", "--pending", "--project", "workspace"];

const cacheOf = (world: TackWorld, name: string, root: string) =>
  readerCacheDirectory(world.stateDirectory, { name, root });

/** Leaves the caches stopped readers leave: of the project's root, of a worktree that left, and of another project. */
const seedCaches = Effect.fnUntraced(function* (world: TackWorld) {
  const own = cacheOf(world, "workspace", world.primaryRoot);
  const left = cacheOf(world, "workspace", world.worktreeRoot);
  const other = cacheOf(world, "other", "/Users/ada/other");
  for (const cache of [own, left, other]) yield* write(`${cache}/build/cache.json`, "{}");
  return { own, left, other };
});

/** Puts a hand-made folder where Tack made the project's link, so Tack cannot remove that link. */
const blockLink = Effect.fnUntraced(function* (world: TackWorld) {
  const fileSystem = yield* FileSystem.FileSystem;
  expectSuccess(yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]));
  expectSuccess(yield* hostTack(world, ["sync", "--project", "workspace", "--apply"]));
  const link = `${world.primaryRoot}/.agents/skills/valid`;
  yield* fileSystem.remove(link);
  yield* write(`${link}/SKILL.md`, "hand-made");
  return fileSystem.remove(link, { recursive: true });
});

const existing = (paths: ReadonlyArray<string>) =>
  Effect.flatMap(FileSystem.FileSystem, (fileSystem) =>
    Effect.filter(paths, (path) => fileSystem.exists(path)),
  );

it.layer(LiveTestLayer)("the reader caches a removal deletes", (test) => {
  test.effect("project remove deletes those of its project, docs off included, and no other", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { own, left, other } = yield* seedCaches(world);
        expectSuccess(yield* hostTack(world, ["extension", "disable", "docs"]));

        const preview = expectSuccess(yield* hostTack(world, remove));
        expect(preview.plan).toMatchObject({
          removal: { readerCaches: [own, left].toSorted() },
        });
        expect(flat(yield* humanTack(world, remove))).toContain("2 reader caches to remove");
        expect(yield* existing([own, left, other])).toEqual([own, left, other]);

        const { applied } = expectSuccess(yield* hostTack(world, [...remove, "--apply"]));
        expect(applied).toMatchObject({
          removal: {
            readerCaches: [own, left].toSorted().map((path) => ({ _tag: "removed", path })),
          },
        });
        expect(yield* existing([own, left, other])).toEqual([other]);
      }),
    ),
  );

  test.effect("project remove deletes the cache a renamed project left under its old name", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { own, other } = yield* seedCaches(world);
        expectSuccess(yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]));
        expectSuccess(yield* hostTack(world, ["project", "rename", "workspace", "app", "--apply"]));
        expectSuccess(yield* hostTack(world, ["project", "remove", "app", "--apply"]));
        expect(yield* existing([own, other])).toEqual([other]);
      }),
    ),
  );

  test.effect("state reset deletes every one, and leaves what is not a cache", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const { own, left, other } = yield* seedCaches(world);
        const notes = `${readerCachesDirectory(world.stateDirectory)}/notes.txt`;
        const file = cacheOf(world, "file", "/Users/ada/file");
        for (const path of [notes, file]) yield* write(path, "mine");
        const target = `${world.stateDirectory}/../elsewhere`;
        yield* write(`${target}/mine.txt`, "mine");
        const link = cacheOf(world, "link", "/Users/ada/link");
        yield* fileSystem.symlink(target, link);

        const preview = expectSuccess(yield* hostTack(world, reset));
        expect(preview.plan).toMatchObject({ readerCaches: [own, left, other].toSorted() });

        expect(expectSuccess(yield* hostTack(world, [...reset, "--apply"])).applied).toMatchObject({
          stateDeleted: true,
        });
        expect(yield* existing([own, left, other, notes, file, link])).toEqual([notes, file, link]);
        expect(yield* fileSystem.readDirectory(target)).toEqual(["mine.txt"]);
      }),
    ),
  );

  test.effect("state reset leaves no empty cache folder", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        yield* seedCaches(world);
        expectSuccess(yield* hostTack(world, [...reset, "--apply"]));
        expect(yield* existing([`${world.stateDirectory}/cache`])).toEqual([]);
      }),
    ),
  );

  test.effect("state clean keeps them, since the project stays registered", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { own, left, other } = yield* seedCaches(world);
        expectSuccess(yield* hostTack(world, ["state", "clean", "--all", "--apply"]));
        expect(yield* existing([own, left, other])).toEqual([own, left, other]);
      }),
    ),
  );
});

it.layer(LiveTestLayer)("the reader caches of a removal that cannot settle", (test) => {
  test.effect("stay with their project until a retry finishes its removal", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { own, left, other } = yield* seedCaches(world);
        const unblock = yield* blockLink(world);
        const run = expectPartial(yield* hostTack(world, [...remove, "--apply"]));
        expect(run.plan).not.toHaveProperty("removal.readerCaches");
        expect(yield* existing([own, left, other])).toEqual([own, left, other]);

        yield* unblock;
        const caches = [own, left].toSorted();
        const preview = expectSuccess(yield* hostTack(world, retry));
        expect(preview.plan).toMatchObject({ readerCaches: caches });
        expect(yield* existing([own, left, other])).toEqual([own, left, other]);

        const { applied } = expectSuccess(yield* hostTack(world, [...retry, "--apply"]));
        expect(applied).toMatchObject({
          readerCaches: caches.map((path) => ({ _tag: "removed", path })),
        });
        expect(yield* existing([own, left, other])).toEqual([other]);
      }),
    ),
  );

  test.effect("all go at once with a reset, which forgets every project", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { own, left, other } = yield* seedCaches(world);
        yield* blockLink(world);
        const run = expectPartial(yield* hostTack(world, [...reset, "--apply"]));
        expect(run.plan).toMatchObject({ readerCaches: [own, left, other].toSorted() });
        expect(yield* existing([own, left, other])).toEqual([]);
      }),
    ),
  );

  test.effect.each(["--all", "--user"])(
    "of an interrupted reset are in the preview of a %s retry as it deletes them",
    (flag) =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const caches = Object.values(yield* seedCaches(world)).toSorted();
          // Picked for the user before any sync, so the reset owes a user link and no project link.
          expectSuccess(
            yield* hostTack(world, ["pick", "include", "source:skill:valid", "--user"]),
          );
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "codex", "--apply"]));
          // The reset stops at the first cache, once it has forgotten the project and before it
          // deletes the state.
          yield* fileSystem.chmod(`${caches[0]}/build`, 0o555);
          const interrupted = yield* hostTack(world, [...reset, "--apply"]);
          yield* fileSystem.chmod(`${caches[0]}/build`, 0o755);
          expect(decodeEnvelope(interrupted.stdout)).toMatchObject({
            diagnostics: [{ code: "state-storage-failed" }],
          });
          expect(yield* existing(caches)).toEqual(caches);

          const again = ["state", "clean", "--pending", flag];
          const preview = expectSuccess(yield* hostTack(world, again));
          expect(preview.plan).toMatchObject({ deletesState: true, readerCaches: caches });

          const run = expectSuccess(yield* hostTack(world, [...again, "--apply"]));
          expect(run.plan).toEqual(preview.plan);
          expect(run.applied).toMatchObject({
            readerCaches: caches.map((path) => ({ _tag: "removed", path })),
            stateDeleted: true,
          });
          expect(yield* existing(caches)).toEqual([]);
        }),
      ),
  );

  test.effect.each([
    { name: "mark", marked: false, locked: "", cause: "permission is denied at " },
    { name: "lock", marked: true, locked: "", cause: "PermissionDenied" },
    { name: "empty", marked: false, locked: "/build", cause: "permission is denied at " },
  ])(
    "keep the project registered when Tack cannot $name one, and say why",
    ({ marked, locked, cause }) =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const { own } = yield* seedCaches(world);
          if (marked) yield* write(readerCacheDropped(own), "");
          yield* fileSystem.chmod(`${own}${locked}`, 0o555);
          const run = yield* hostTack(world, [...remove, "--apply"]);
          yield* fileSystem.chmod(`${own}${locked}`, 0o755);
          expect(decodeEnvelope(run.stdout)).toMatchObject({
            status: "failure",
            diagnostics: [
              {
                code: "state-storage-failed",
                details: { operation: "remove a reader cache", path: own },
              },
            ],
          });
          const said = flat(run.stdout);
          expect(said).toContain(`could not remove the reader cache at ${own}: `);
          expect(said).toContain(locked === "" ? cause : `${cause}${own}${locked}. `);
          expect(decodeEnvelope(run.stdout).next.join(" ")).toContain(
            "project remove workspace --apply",
          );
          expect(said).toContain("run the same command again");
          expectSuccess(yield* hostTack(world, [...remove, "--apply"]));
          expect(yield* existing([own])).toEqual([]);
        }),
      ),
  );
});

it.layer(LiveTestLayer)("the reader cache a reader leaves or removes itself", (test) => {
  test.effect("goes with a later removal when its reader was killed after its project went", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { other } = yield* seedCaches(world);
        const orphan = cacheOf(world, "gone", "/Users/ada/gone");
        yield* write(readerCacheDropped(orphan), "");
        expectSuccess(yield* hostTack(world, [...remove, "--apply"]));
        expect(yield* existing([orphan, other])).toEqual([other]);
      }),
    ),
  );

  test.effect("stays when its project was registered again since", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { own } = yield* seedCaches(world);
        yield* write(readerCacheDropped(own), "");
        const api = `${world.stateDirectory}/../api`;
        yield* (yield* FileSystem.FileSystem).makeDirectory(api);
        yield* runGit(api, ["init", "--quiet"]);
        expectRegisteredWithoutAdapters(
          yield* hostTack(world, ["project", "add", "api", "--repository-cwd", api, "--apply"]),
        );
        const run = expectSuccess(yield* hostTack(world, ["project", "remove", "api", "--apply"]));
        expect(run.plan).not.toHaveProperty("removal.readerCaches");
        expect(yield* existing([own])).toEqual([own]);
      }),
    ),
  );

  test.effect(
    "stays without a lock, with the system's own cause, when no folder denies access",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const { own } = yield* seedCaches(world);
          const fileSystem = yield* faultyFileSystem({
            remove: (path) => (path === own ? platformTestError("remove") : undefined),
          });
          const error = yield* Effect.flip(removeReaderCaches(world.stateDirectory, [own])).pipe(
            Effect.provideService(FileSystem.FileSystem, fileSystem),
          );
          expect(error.message).toContain(`${own}: the path is not valid. Fix that`);
          expect(yield* existing([`${own}/build/cache.json`, readerCacheLock(own)])).toEqual([
            `${own}/build/cache.json`,
          ]);
        }),
      ),
  );

  test.effect("counts as removed when its reader removes it while the command runs", () =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const gone = cacheOf(world, "workspace", world.primaryRoot);
        expect(yield* removeReaderCaches(world.stateDirectory, [gone])).toEqual([
          { _tag: "removed", path: gone },
        ]);
      }),
    ),
  );
});

it.layer(LiveTestLayer)("the reader cache a running reader holds", (test) => {
  test.effect.each([
    { name: "project remove", command: remove },
    { name: "state reset", command: reset },
  ])("stays through $name, and goes when the reader stops", ({ command }) =>
    withTackWorld((world) =>
      Effect.gen(function* () {
        const { own } = yield* seedCaches(world);
        const session = yield* Scope.make();
        const project = { name: "workspace", root: world.primaryRoot };
        expect(
          yield* holdReaderCache(world.stateDirectory, project).pipe(Scope.provide(session)),
        ).toBe(own);

        const run = expectSuccess(yield* hostTack(world, [...command, "--apply"]));
        expect(JSON.stringify(run.applied)).toContain(
          JSON.stringify({ _tag: "in-use", path: own }),
        );
        expect(yield* existing([`${own}/build/cache.json`])).toHaveLength(1);

        yield* Scope.close(session, Exit.void);
        expect(yield* existing([own])).toEqual([]);
      }),
    ),
  );
});
