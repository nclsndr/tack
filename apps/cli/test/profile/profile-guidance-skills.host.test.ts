import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import {
  generatedSkillFolder,
  hostTack,
  teamGuidance,
  teamGuidanceSkillName,
  withTackWorld,
  type TackWorld,
} from "#test/support/tack-world.ts";

/**
 * Registers beside the world's source a `team` source with guidance, whose opt-in skill `audit`
 * no namespace links until its profile `ci`, or `other`, brings it, and turns Claude Code on.
 * Returns where the project `workspace` links the team's guidance skill, and its folder.
 */
const addProfiledTeam = Effect.fnUntraced(function* (fixture: TackWorld) {
  const path = yield* Path.Path;
  const team = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "team"), {
    "tack.yaml": declare(
      "team",
      ...teamGuidance,
      "skills: [{path: skills}]",
      "profiles: [{name: ci, path: ci.yaml}]",
    ),
    "ci.yaml": "version: 1\nname: ci\nmembers: [team:skill:audit]\n",
    "skills/audit/SKILL.md": skillText("audit", { tack: ["activation: opt-in"] }),
  });
  expectSuccess(yield* hostTack(fixture, ["source", "add", team, "--apply"]));
  expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
  return {
    team,
    link: path.join(fixture.primaryRoot, ".claude", "skills", teamGuidanceSkillName),
    folder: generatedSkillFolder(fixture, teamGuidanceSkillName, "workspace"),
  };
});

it.layer(LiveTestLayer)("the guidance skills of a profile's sources", (profileIt) => {
  profileIt.effect(
    "links the guidance skill of a source an enabled profile brings on the next sync, and removes it once the profile is off",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const { link, folder } = yield* addProfiledTeam(fixture);
          const project = ["--project", "workspace"];
          expectSuccess(yield* hostTack(fixture, ["sync", ...project, "--apply"]));
          expect(yield* fs.exists(link)).toBe(false);

          expectSuccess(yield* hostTack(fixture, ["profile", "enable", "team:ci", ...project]));
          expectSuccess(yield* hostTack(fixture, ["sync", ...project, "--apply"]));
          expect(yield* fs.realPath(link)).toBe(folder);

          expectSuccess(yield* hostTack(fixture, ["profile", "disable", "team:ci", ...project]));
          expectSuccess(yield* hostTack(fixture, ["sync", ...project, "--apply"]));
          expect(yield* fs.exists(link)).toBe(false);
          expect(yield* fs.exists(folder)).toBe(false);
        }),
      ),
  );

  profileIt.effect(
    "removes the guidance links and folder of the source a forced profile application drops, and writes the new source's",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { link, folder } = yield* addProfiledTeam(fixture);
          const ops = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "ops"), {
            "tack.yaml": declare(
              "ops",
              "guidance:",
              "  - when: Before you deploy.",
              "    body: Ask ops.",
              "skills: [{path: skills}]",
              "profiles: [{name: deploy, path: deploy.yaml}]",
            ),
            "deploy.yaml": "version: 1\nname: deploy\nmembers: [ops:skill:ship]\n",
            "skills/ship/SKILL.md": skillText("ship", { tack: ["activation: opt-in"] }),
          });
          expectSuccess(yield* hostTack(fixture, ["source", "add", ops, "--apply"]));
          const apply = (profile: string) =>
            hostTack(fixture, [
              "profile",
              "apply",
              profile,
              "--project",
              "workspace",
              "--target-root",
              fixture.primaryRoot,
              "--force",
              "--apply",
            ]);
          expectSuccess(yield* apply("team:ci"));
          expect(yield* fs.realPath(link)).toBe(folder);

          expectSuccess(yield* apply("ops:deploy"));
          expect(yield* fs.exists(link)).toBe(false);
          expect(yield* fs.exists(folder)).toBe(false);
          expect(
            yield* fs.realPath(
              path.join(fixture.primaryRoot, ".claude", "skills", "ops-guidance-tk"),
            ),
          ).toBe(generatedSkillFolder(fixture, "ops-guidance-tk", "workspace"));
        }),
      ),
  );
});
