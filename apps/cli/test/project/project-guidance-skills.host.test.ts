import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { StatusPayloadSchema } from "../../src/domain/status/status-schema.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { commandGroup, declare, hookText } from "#test/support/source-tree.ts";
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

  projectIt.effect(
    "writes no guidance skill for a source while the harness skips each of its selected hooks",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const events = (...names: ReadonlyArray<string>) =>
            hookText("tack-review", {
              hooks: Object.fromEntries(names.map((name) => [name, [commandGroup("tack-review")]])),
            });
          // Codex runs no Notification hook, so it gets none of this one.
          const team = yield* addHookSource(fixture, {
            "tack.yaml": declare("team", ...teamGuidance, "hooks: [{path: hooks}]"),
            "hooks/review-batches.json": events("Stop", "Notification"),
          });
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]));
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "team:hook:review-batches", "--user"]),
          );
          const link = path.join(fixture.homeDirectory, ".agents", "skills", teamGuidanceSkillName);
          const folder = generatedSkillFolder(fixture, teamGuidanceSkillName);
          const user = (...arguments_: ReadonlyArray<string>) =>
            hostTack(fixture, [...arguments_, "--user"]).pipe(Effect.map(expectSuccess));
          /** The preview, what applying leaves, and a status with nothing left to do agree. */
          const settles = Effect.fnUntraced(function* (
            written: boolean,
            ...scope: ReadonlyArray<string>
          ) {
            const preview = JSON.stringify((yield* user("sync", ...scope)).plan);
            expect(preview.includes(folder)).toBe(written);
            yield* user("sync", ...scope, "--apply");
            expect(yield* fs.exists(link)).toBe(written);
            expect(yield* fs.exists(folder)).toBe(written);
            const status = JSON.stringify((yield* user("status")).result);
            expect(status.includes(teamGuidanceSkillName)).toBe(written);
          });
          yield* settles(false);

          const hook = path.join(team, "hooks", "review-batches.json");
          yield* fs.writeFileString(hook, events("Stop"));
          yield* settles(true);
          // A clean takes the skill out with its link, and the next sync writes it again.
          yield* user("state", "clean", "--apply");
          expect(yield* fs.exists(folder)).toBe(false);
          yield* settles(true);

          // Skipped again, its entry and its guidance skill leave, also in a sync of the source alone.
          yield* fs.writeFileString(hook, events("Stop", "Notification"));
          yield* user("sync", "--source", "team", "--apply");
          expect(yield* fs.exists(link)).toBe(false);
          expect(yield* fs.exists(folder)).toBe(false);
          yield* settles(false);
        }),
      ),
  );

  projectIt.effect(
    "counts a project's hook for guidance only where a root's shared hook file takes it",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* addHookSource(fixture, {
            "tack.yaml": declare("team", ...teamGuidance, "hooks: [{path: hooks}]"),
            "hooks/guard.json": hookText("${TACK_HOOK_DIR}/check.sh"),
            "hooks/check.sh": "#!/bin/sh\n",
          });
          expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "codex", "--apply"]));
          const project = ["--project", "workspace"];
          expectSuccess(
            yield* hostTack(fixture, ["project", "hooks", "enable", "codex", ...project]),
          );
          const folder = generatedSkillFolder(fixture, teamGuidanceSkillName, "workspace");
          const pick = (hook: string) =>
            hostTack(fixture, ["pick", "include", `team:hook:${hook}`, ...project]);
          const sync = (world: typeof fixture) =>
            hostTack(world, ["sync", ...project, "--apply"]).pipe(Effect.map(expectSuccess));
          const homeless = { ...fixture, homeDirectory: "" };
          /** The hooks status reports as undelivered to Codex without HOME. */
          const undelivered = () =>
            hostTack(homeless, ["status", ...project]).pipe(
              Effect.map((run) =>
                Schema.decodeUnknownSync(StatusPayloadSchema)(
                  expectSuccess(run).result,
                ).namespaces.flatMap((namespace) =>
                  namespace.undelivered.map(({ address, reason }) => `${address.name} ${reason}`),
                ),
              ),
            );

          // This hook names its folder, which no file a team may commit takes.
          expectSuccess(yield* pick("guard"));
          yield* sync(fixture);
          expect(yield* fs.exists(folder)).toBe(false);
          // Without HOME no hook is written, so a first sync writes no guidance skill either.
          expectSuccess(yield* pick("review-batches"));
          yield* sync(homeless);
          expect(yield* fs.exists(folder)).toBe(false);
          expect(yield* undelivered()).toEqual([
            "guard hook-skipped",
            "review-batches hook-skipped",
          ]);
          yield* sync(fixture);
          expect(yield* fs.exists(folder)).toBe(true);
          // A hook already written stays and runs without HOME, and so does its guidance skill.
          yield* sync(homeless);
          expect(yield* fs.exists(folder)).toBe(true);
          expect(yield* undelivered()).toEqual(["guard hook-skipped"]);
          expect(yield* fs.exists(path.join(fixture.primaryRoot, ".codex", "hooks.json"))).toBe(
            true,
          );
        }),
      ),
  );
});
