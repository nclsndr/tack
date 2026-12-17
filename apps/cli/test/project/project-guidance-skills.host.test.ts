import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expectSuccess } from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare } from "#test/support/source-tree.ts";
import {
  addHookSource,
  generatedSkillFolder,
  hostTack,
  teamGuidance,
  teamGuidanceSkillName,
  withTackWorld,
  worldGuidanceSkillName,
} from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("the guidance skills of a project", (projectIt) => {
  projectIt.effect("project add writes and links the guidance skill of the source it links", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        const app = path.join(path.dirname(fixture.primaryRoot), "app");
        yield* fs.makeDirectory(app, { recursive: true });
        yield* runGit(app, ["init", "-q"]);
        const root = yield* fs.realPath(app);
        const link = path.join(root, ".claude", "skills", worldGuidanceSkillName);
        const folder = generatedSkillFolder(fixture, worldGuidanceSkillName, "app");
        // The preview writes nothing.
        expectSuccess(
          yield* hostTack(fixture, ["project", "add", "app", "--repository-cwd", root]),
        );
        expect(yield* fs.exists(folder)).toBe(false);

        expectSuccess(
          yield* hostTack(fixture, ["project", "add", "app", "--repository-cwd", root, "--apply"]),
        );
        expect(yield* fs.realPath(link)).toBe(folder);
        expect(yield* fs.readFileString(path.join(folder, "SKILL.md"))).toContain(
          `name: ${worldGuidanceSkillName}`,
        );
      }),
    ),
  );

  projectIt.effect(
    "links the guidance skill of a source whose hooks alone reach the project only while the project's hooks are on",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(fixture, {
            "tack.yaml": declare("team", ...teamGuidance, "hooks: [{path: hooks}]"),
          });
          // Codex writes a project's hooks only into the file its team may commit.
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]));
          const project = ["--project", "workspace"];
          const link = path.join(fixture.primaryRoot, ".agents", "skills", teamGuidanceSkillName);
          const folder = generatedSkillFolder(fixture, teamGuidanceSkillName, "workspace");
          const sync = () => hostTack(fixture, ["sync", ...project, "--apply"]);
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "team:hook:review-batches", ...project]),
          );
          yield* sync();
          expect(yield* fs.exists(link)).toBe(false);

          expectSuccess(
            yield* hostTack(fixture, ["project", "hooks", "enable", "codex", ...project]),
          );
          expectSuccess(yield* sync());
          expect(yield* fs.realPath(link)).toBe(folder);

          expectSuccess(
            yield* hostTack(fixture, ["project", "hooks", "disable", "codex", ...project]),
          );
          yield* sync();
          expect(yield* fs.exists(link)).toBe(false);
          expect(yield* fs.exists(folder)).toBe(false);
        }),
      ),
  );
});
