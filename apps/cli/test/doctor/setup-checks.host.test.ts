import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import {
  addShadowingSources,
  hostTack,
  registerClashingSource,
  withTackWorld,
  type TackWorld,
} from "#test/support/tack-world.ts";
import { enableAdapters } from "../../src/features/reconciliation/adapter.test-support.ts";

const setupChecks = [
  "resource-shadowed",
  "resource-name-clash",
  "projects-unmatched",
  "root-source-unregistered",
  "link-not-ignored",
];

/** The doctor checks of the setup warnings, by ID. */
const doctorChecks = Effect.fnUntraced(function* (fixture: TackWorld) {
  const envelope = expectSuccess(yield* hostTack(fixture, ["doctor"]));
  const { checks } = Schema.decodeUnknownSync(DoctorReportSchema)(envelope.result);
  return Object.fromEntries(
    checks.filter(({ id }) => setupChecks.includes(id)).map((check) => [check.id, check]),
  );
});

/** The doctor checks of the setup warnings, by ID, with their outcome and command. */
const doctorSetup = Effect.fnUntraced(function* (fixture: TackWorld) {
  const checks = yield* doctorChecks(fixture);
  return Object.fromEntries(
    Object.values(checks).map(({ id, outcome, next }) => [
      id,
      next === undefined ? outcome : [outcome, ...next],
    ]),
  );
});

it.layer(LiveTestLayer)("the setup checks of doctor", (doctorIt) => {
  doctorIt.effect("passes every setup check on a setup with nothing to warn about", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        expect(yield* doctorSetup(fixture)).toEqual(
          Object.fromEntries(setupChecks.map((id) => [id, "ok"])),
        );
      }),
    ),
  );

  doctorIt.effect(
    "warns about a name a source shares with a built-in skill, and says to rename the other one",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const mine = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "mine"), {
            "tack.yaml": declare("mine", "skills: [{path: skills}]"),
            "skills/use-tack/SKILL.md": skillText("use-tack", { tack: ["activation: opt-in"] }),
          });
          // A later edit gives it the name of a built-in skill, which `source add` refuses.
          yield* registerClashingSource(fixture, mine);
          const clash = (yield* doctorChecks(fixture))["resource-name-clash"];
          expect(clash?.outcome).toBe("warning");
          expect(clash?.message).toBe(
            "2 sources hold the skill use-tack: tack:skill:use-tack and mine:skill:use-tack. Each skill or agent name is unique across Tack's sources: rename all but one of each, never a built-in one: its folder or file, and the name in it. tack catalog lists each reference.",
          );
        }),
      ),
  );

  doctorIt.effect(
    "warns about a name two sources share, an unregistered root source and unignored links",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* enableAdapters(fixture.options, ["claude"]);
          const team = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "team"), {
            "tack.yaml": declare("team", "skills: [{path: skills}]"),
            "skills/valid/SKILL.md": skillText("valid", {
              tack: ["activation: opt-in"],
            }),
          });
          // Its skill takes the name of the world source's, which `source add` refuses.
          yield* registerClashingSource(fixture, team);
          // The project's own repository declares a source nobody registered.
          yield* fileSystem.writeFileString(
            path.join(fixture.primaryRoot, "tack.yaml"),
            declare("app", "skills: []"),
          );
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          const stateDirectory = ["--state-dir", fixture.stateDirectory];
          expect(yield* doctorSetup(fixture)).toEqual({
            "resource-shadowed": "ok",
            "resource-name-clash": ["warning", "tack", "catalog", ...stateDirectory],
            "projects-unmatched": "ok",
            // By path, as doctor may run from any folder.
            "root-source-unregistered": [
              "warning",
              "tack",
              "source",
              "add",
              fixture.primaryRoot,
              ...stateDirectory,
            ],
            "link-not-ignored": [
              "warning",
              "tack",
              "status",
              "--project",
              "workspace",
              "--details",
              ...stateDirectory,
            ],
          });

          // Git's answer decides: once .gitignore names every link, the warning goes.
          yield* fileSystem.writeFileString(
            path.join(fixture.primaryRoot, ".gitignore"),
            "/.claude/skills/valid\n/.claude/skills/source-guidance-tk\n",
          );
          expect(yield* doctorSetup(fixture)).toMatchObject({ "link-not-ignored": "ok" });

          // A second project's root declares a source too: the one check names both roots.
          const other = path.join(path.dirname(fixture.sourceDirectory), "other");
          yield* fileSystem.makeDirectory(other);
          yield* runGit(other, ["init", "-q"]);
          yield* fileSystem.writeFileString(
            path.join(other, "tack.yaml"),
            declare("other", "skills: []"),
          );
          expectSuccess(
            yield* hostTack(fixture, [
              "project",
              "add",
              "other",
              "--repository-cwd",
              other,
              "--apply",
            ]),
          );
          const roots = (yield* doctorChecks(fixture))["root-source-unregistered"];
          expect(roots?.message).toContain(`root ${fixture.primaryRoot} holds`);
          expect(roots?.message).toContain(`root ${yield* fileSystem.realPath(other)} holds`);
        }),
      ),
  );

  doctorIt.effect("warns about a scoped resource before any project is registered", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        yield* addShadowingSources(fixture);
        expectSuccess(yield* hostTack(fixture, ["project", "remove", "workspace", "--apply"]));
        const checks = yield* doctorChecks(fixture);
        // The source came before the project: this is the case the warning is for.
        expect(checks["projects-unmatched"]).toMatchObject({ outcome: "warning" });
      }),
    ),
  );

  doctorIt.effect(
    "names every clash in one check, leaves out a bundle's sources, and in a fixed project names the user's exclude",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          yield* addShadowingSources(fixture);
          // Both clashes, the skill and the agent, are in the one check.
          const clashes = yield* doctorChecks(fixture);
          expect(clashes["resource-name-clash"]?.message).toMatch(
            /the agent reviewer: .*the skill review: /u,
          );
          // Two shadows: doctor shows the first and names the command that lists both.
          expect(clashes["resource-shadowed"]?.message).toContain(
            "And 1 more warning of this kind, which tack status --all lists.",
          );

          // A fixed profile in the project, applied from a bundle of team's review.
          const team = path.join(path.dirname(fixture.sourceDirectory), "team");
          yield* seedSource(team, {
            "tack.yaml": declare(
              "team",
              "skills: [{path: skills}]",
              "agents: [{path: agents}]",
              "profiles: [{name: ci, path: ci.yaml}]",
            ),
            "ci.yaml": "version: 1\nname: ci\nmembers: [team:skill:review]\n",
          });
          const file = path.join(path.dirname(fixture.sourceDirectory), "ci.tar.gz");
          expectSuccess(yield* hostTack(fixture, ["bundle", "export", "team:ci", file, "--apply"]));
          const target = ["--project", "workspace", "--target-root", fixture.primaryRoot];
          // The project already holds links, which the application replaces.
          expectSuccess(
            yield* hostTack(fixture, ["bundle", "apply", file, ...target, "--force", "--apply"]),
          );

          const fixed = yield* doctorChecks(fixture);
          // The bundle's copy of review and reviewer is no further clash.
          expect(fixed["resource-name-clash"]?.message).toBe(
            clashes["resource-name-clash"]?.message,
          );
          // Picks are refused in a fixed project, so the user's side gives way.
          expect(fixed["resource-shadowed"]?.next).toEqual([
            "tack",
            "pick",
            "exclude",
            "ada:skill:review",
            "--user",
            "--state-dir",
            fixture.stateDirectory,
          ]);
          expect(fixed["resource-shadowed"]?.message).toContain("to keep only the project's.");
        }),
      ),
  );
});
