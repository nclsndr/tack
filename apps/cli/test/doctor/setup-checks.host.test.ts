import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource, skillText } from "#test/support/source-tree.ts";
import { hostTack, withTackWorld, type TackWorld } from "#test/support/tack-world.ts";
import { enableAdapters } from "../../src/features/reconciliation/adapter.test-support.ts";

const setupChecks = [
  "resource-shadowed",
  "resource-name-clash",
  "projects-unmatched",
  "root-source-unregistered",
  "link-not-ignored",
];

/** The doctor checks of the setup warnings, by ID, with their outcome and command. */
const doctorSetup = Effect.fnUntraced(function* (fixture: TackWorld) {
  const envelope = expectSuccess(yield* hostTack(fixture, ["doctor"]));
  const { checks } = Schema.decodeUnknownSync(DoctorReportSchema)(envelope.result);
  return Object.fromEntries(
    checks
      .filter(({ id }) => setupChecks.includes(id))
      .map(({ id, outcome, next }) => [id, next === undefined ? outcome : [outcome, ...next]]),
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
          expectSuccess(yield* hostTack(fixture, ["source", "add", team, "--apply"]));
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
            "link-not-ignored": "warning",
          });

          // Git's answer decides: once .gitignore names every link, the warning goes.
          yield* fileSystem.writeFileString(
            path.join(fixture.primaryRoot, ".gitignore"),
            "/.claude/skills/valid\n/.claude/skills/tack-sources\n",
          );
          expect(yield* doctorSetup(fixture)).toMatchObject({ "link-not-ignored": "ok" });
        }),
      ),
  );
});
