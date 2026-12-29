import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { join } from "node:path";
import {
  applyBundle,
  revisionsKept,
  target,
  withRevisions,
} from "#test/support/bundle-revisions.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { tackProcess } from "#test/support/tack-process.ts";
import { hostTack, type TackWorld } from "#test/support/tack-world.ts";

/** A real SIGKILL while `tack bundle apply` writes the payload, then the next command. */

const crashEntrypoint = join(import.meta.dirname, "../fixtures/crash-bundle-apply.ts");

/** Applies a bundle over another in a process that dies while it writes the payload file `crashPath`. */
const killedApply = Effect.fnUntraced(function* (
  world: TackWorld,
  files: { readonly first: string; readonly second: string },
  crashPath: string,
) {
  const superseded = yield* applyBundle(world, files.first);
  const command = ["bundle", "apply", files.second, ...target(world), "--apply"];
  const killed = yield* tackProcess(["--json", ...command], {
    cwd: world.primaryRoot,
    entrypoint: crashEntrypoint,
    env: { TACK_TEST_CRASH_PATH: crashPath },
    home: world.homeDirectory,
    state: world.stateDirectory,
  });
  expect(killed).toMatchObject({ exitCode: 137, stdout: "" });
  const kept = yield* revisionsKept(world);
  // The folder it began has a registration, which is what tells it from a foreign one.
  expect(kept.payloads).toHaveLength(2);
  expect(kept.registered.toSorted()).toEqual(kept.payloads);
  return { command, superseded };
});

it.layer(LiveTestLayer)("a bundle apply killed while it writes the payload", (test) => {
  test.effect.each([
    ["a skill file", "skills/keep/SKILL.md"],
    ["the manifest, its last file", "manifest.json"],
  ] as const)(
    "is finished by the same command, after a kill at %s",
    ([, crashPath]) =>
      withRevisions((world, files) =>
        Effect.gen(function* () {
          const { command, superseded } = yield* killedApply(world, files, crashPath);
          expectSuccess(yield* hostTack(world, command));
          const kept = yield* revisionsKept(world);
          expect(kept.payloads).toHaveLength(1);
          expect(kept.payloads).not.toContain(superseded);
          expect(kept.registered).toEqual(kept.payloads);
          for (const check of [["status", "--all"], ["sync", "--all"], ["doctor"]])
            expectSuccess(yield* hostTack(world, check));
        }),
      ),
    60_000,
  );

  test.effect(
    "leaves what state clean --pending removes, and the bundle it was to replace",
    () =>
      withRevisions((world, files) =>
        Effect.gen(function* () {
          const { superseded } = yield* killedApply(world, files, "manifest.json");
          for (const check of [["status", "--all"], ["sync", "--all"], ["doctor"]])
            expect((yield* hostTack(world, check)).exitCode).toBe(1);
          expectSuccess(
            yield* hostTack(world, ["state", "clean", "--pending", "--all", "--apply"]),
          );
          expect(yield* revisionsKept(world)).toEqual({
            payloads: [superseded],
            registered: [superseded],
          });
          expectSuccess(yield* hostTack(world, ["status", "--all"]));
        }),
      ),
    60_000,
  );
});
