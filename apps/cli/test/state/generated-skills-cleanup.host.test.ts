import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { SelectedRemovalPlanSchema } from "../../src/features/removal/selected-removal.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import {
  generatedSkillFolder,
  hostTack,
  humanTack,
  withTackWorld,
  worldGuidanceSkillName,
} from "#test/support/tack-world.ts";

const cleanPlanOf = Schema.decodeUnknownSync(SelectedRemovalPlanSchema);
const flat = (text: string) => text.replaceAll(/\s+/gu, " ");

it.layer(LiveTestLayer)("the generated skills a cleanup removes", (cleanupIt) => {
  cleanupIt.effect(
    "a clean previews the generated skill folders that go with their last link, and applying removes exactly those",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          const folder = generatedSkillFolder(fixture, worldGuidanceSkillName, "workspace");
          const clean = ["state", "clean", "--project", "workspace"];
          const preview = cleanPlanOf(expectSuccess(yield* hostTack(fixture, clean)).plan);
          expect(preview.generatedFolders).toEqual([folder]);
          expect(flat(yield* humanTack(fixture, clean))).toContain(
            "1 generated skill folder goes with its last link.",
          );

          expectSuccess(yield* hostTack(fixture, [...clean, "--apply"]));
          expect(yield* fs.exists(folder)).toBe(false);
          // The user's generated skills keep their links, and so their folders.
          expect(yield* fs.exists(generatedSkillFolder(fixture, "tack-guidance-tk"))).toBe(true);
        }),
      ),
  );

  cleanupIt.effect("a reset names the generated skills folder it deletes, and deletes it", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
        expect(flat(yield* humanTack(fixture, ["state", "reset"]))).toContain(
          "Scope every managed link, hook entry and retained cleanup obligation, and the generated skills folder",
        );
        expectSuccess(yield* hostTack(fixture, ["state", "reset", "--apply"]));
        expect(yield* fs.exists(path.join(fixture.stateDirectory, "generated"))).toBe(false);
      }),
    ),
  );
});
