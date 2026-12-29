import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import {
  applyBundle,
  exportRevision,
  payloadOf,
  revisionsKept,
  supersedeByProfile,
  target,
} from "#test/support/bundle-revisions.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { hostTack, withTackWorld, type TackWorld } from "#test/support/tack-world.ts";

/**
 * The world with Claude Code on, a temporary folder of its own for each run, and the bundle of a
 * skill `keep` whose folder `references` is read-only. A test must end the application it makes:
 * the world cannot be removed while a read-only folder is in it. `later` is another bundle of the
 * same skill, without the folder.
 */
const withReadOnlyBundle = <A, E, R>(
  use: (world: TackWorld, file: string, later: string) => Effect.Effect<A, E, R>,
) =>
  withTackWorld((plain) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const temporaryDirectory = path.join(path.dirname(plain.sourceDirectory), "temporary");
      yield* fs.makeDirectory(temporaryDirectory);
      const world = { ...plain, temporaryDirectory };
      expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
      const file = yield* exportRevision(world, "locked", ["keep"], { readOnlyFolder: true });
      const later = yield* exportRevision(world, "later", ["keep"]);
      return yield* use(world, file, later);
    }),
  );

/** The folders a bundle check left in the temporary folder of the world. */
const leftovers = Effect.fnUntraced(function* (world: TackWorld) {
  const fs = yield* FileSystem.FileSystem;
  return (yield* fs.readDirectory(world.temporaryDirectory ?? "")).filter((name) =>
    name.startsWith("tack-bundle-check-"),
  );
});

it.layer(LiveTestLayer)("a bundle with a read-only folder", (test) => {
  test.effect("exports, checks and applies with its modes, and leaves no temporary folder", () =>
    withReadOnlyBundle((world, file) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        expect(yield* leftovers(world), "bundle export").toEqual([]);
        for (const command of [
          ["bundle", "check", file],
          ["bundle", "apply", file, ...target(world)],
        ]) {
          expectSuccess(yield* hostTack(world, command));
          expect(yield* leftovers(world), command.join(" ")).toEqual([]);
        }
        const identity = yield* applyBundle(world, file);
        expect(yield* leftovers(world), "bundle apply --apply").toEqual([]);

        const skill = `${payloadOf(world, identity)}/sources/source-0/skills/keep`;
        expect((yield* fs.stat(`${skill}/references`)).mode & 0o777).toBe(0o555);
        expect(yield* fs.realPath(`${world.primaryRoot}/.claude/skills/keep`)).toBe(skill);
        expectSuccess(yield* hostTack(world, ["project", "remove", "workspace", "--apply"]));
      }),
    ),
  );

  test.effect.each([
    ["another bundle apply", (world: TackWorld, later: string) => applyBundle(world, later)],
    [
      "a profile apply, then a pending clean",
      (world: TackWorld) =>
        supersedeByProfile(world).pipe(
          Effect.andThen(hostTack(world, ["state", "clean", "--pending", "--all", "--apply"])),
          Effect.map(expectSuccess),
        ),
    ],
    [
      "a project remove",
      (world: TackWorld) =>
        hostTack(world, ["project", "remove", "workspace", "--apply"]).pipe(
          Effect.map(expectSuccess),
        ),
    ],
    [
      "a state reset",
      (world: TackWorld) =>
        hostTack(world, ["state", "reset", "--apply"]).pipe(Effect.map(expectSuccess)),
    ],
  ] as const)("goes whole with %s", ([, end]) =>
    withReadOnlyBundle((world, file, later) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* applyBundle(world, file);
        expect((yield* revisionsKept(world)).payloads).toEqual([identity]);
        yield* end(world, later);
        expect(yield* fs.exists(payloadOf(world, identity))).toBe(false);
        expect(yield* leftovers(world)).toEqual([]);
      }),
    ),
  );
});
