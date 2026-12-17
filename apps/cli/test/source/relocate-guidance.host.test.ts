import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { SyncPlanSchema } from "../../src/domain/reconciliation/sync-schema.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import {
  generatedSkillFolder,
  hostTack,
  withTackWorld,
  worldGuidanceSkillName,
} from "#test/support/tack-world.ts";

const syncPlanOf = Schema.decodeUnknownSync(SyncPlanSchema);

it.layer(LiveTestLayer)("a relocated source's guidance skill", (relocateIt) => {
  relocateIt.effect(
    "is stale after the move, and a sync of every target writes it again with the new folder",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          const skill = path.join(
            generatedSkillFolder(fixture, worldGuidanceSkillName, "workspace"),
            "SKILL.md",
          );
          expect(yield* fs.readFileString(skill)).toContain(fixture.sourceDirectory);

          const moved = path.join(path.dirname(fixture.sourceDirectory), "moved");
          yield* fs.rename(fixture.sourceDirectory, moved);
          // A source that is gone has no label: its old folder names it.
          expectSuccess(
            yield* hostTack(fixture, ["source", "relocate", fixture.sourceDirectory, moved]),
          );
          const preview = syncPlanOf(
            expectSuccess(yield* hostTack(fixture, ["sync", "--all"])).plan,
          );
          expect(
            preview.generatedSkills?.find(
              ({ name, namespace }) =>
                name === worldGuidanceSkillName && namespace._tag === "project",
            )?.state,
          ).toBe("stale");

          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          const written = yield* fs.readFileString(skill);
          expect(written).toContain(`\`${moved}\``);
          expect(written).not.toContain(`\`${fixture.sourceDirectory}\``);
        }),
      ),
  );
});
