import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { userResourcesSkillName } from "../../src/domain/generated/user-resources-skill.ts";
import { SyncPlanSchema } from "../../src/domain/reconciliation/sync-schema.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, declare, seedSource } from "#test/support/source-tree.ts";
import {
  generatedSkillFolder,
  hostTack,
  humanTack,
  teamGuidance,
  teamGuidanceSkillName,
  withTackWorld,
} from "#test/support/tack-world.ts";

const syncPlanOf = Schema.decodeUnknownSync(SyncPlanSchema);

it.layer(LiveTestLayer)("a sync limited to one adapter", (syncIt) => {
  syncIt.effect(
    "leaves the user's resources skill and the other adapter's guidance links as a full sync wrote them, so a full sync after it plans nothing",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          // `team` holds an agent alone, which Claude Code links and Codex does not.
          const team = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "team"), {
            "tack.yaml": declare("team", ...teamGuidance, "agents: [{path: agents}]"),
            "agents/auditor.md": agentText("auditor"),
          });
          for (const args of [
            ["source", "add", team, "--apply"],
            ["adapter", "enable", "claude", "codex", "--apply"],
            ["pick", "include", "team:agent:auditor", "--user"],
            ["pick", "include", "source:skill:valid", "--user"],
            ["sync", "--user", "--apply"],
          ])
            expectSuccess(yield* hostTack(fixture, args));
          const resources = path.join(
            generatedSkillFolder(fixture, userResourcesSkillName),
            "SKILL.md",
          );
          const written = yield* fs.readFileString(resources);
          expect(written).toContain("`auditor` (agent)");
          const links = [".claude", ".agents"].map((folder) =>
            path.join(fixture.homeDirectory, folder, "skills", teamGuidanceSkillName),
          );
          for (const link of links) expect(yield* fs.exists(link), link).toBe(true);

          expectSuccess(
            yield* hostTack(fixture, ["sync", "--user", "--adapter", "codex", "--apply"]),
          );
          expect(yield* fs.readFileString(resources)).toBe(written);
          for (const link of links) expect(yield* fs.exists(link), link).toBe(true);

          const full = syncPlanOf(expectSuccess(yield* hostTack(fixture, ["sync", "--user"])).plan);
          expect(full.generatedSkills?.map(({ name }) => name)).toContain(teamGuidanceSkillName);
          expect(full.generatedSkills?.filter(({ state }) => state !== "current")).toEqual([]);
          expect(yield* humanTack(fixture, ["sync", "--user"])).toContain("No change is planned.");
        }),
      ),
  );
});
