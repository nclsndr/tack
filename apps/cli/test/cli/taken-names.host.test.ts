import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { runGit } from "#test/support/git.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { bareSkillText, declare, seedSource, write } from "#test/support/source-tree.ts";
import { hostTack, humanTack, withTackWorld, type TackWorld } from "#test/support/tack-world.ts";

/** The message Tack gives the world source's skill named like the user's resources skill. */
const takenName = (fixture: TackWorld) =>
  `The skill tack-user-resources of the source source at ${fixture.sourceDirectory}/skills/tack-user-resources has the name of the skill Tack generates for the skills and agents linked for the user. Each skill or agent name is unique across Tack's sources and the skills Tack generates. Rename that skill: its folder and the name in its SKILL.md.`;

/**
 * The world, linked for Claude Code, then given a skill named like the user's resources skill in
 * its registered source: a taken generated name every command meets.
 */
const withTakenName = <A, E, R>(use: (fixture: TackWorld) => Effect.Effect<A, E, R>) =>
  withTackWorld((fixture) =>
    Effect.gen(function* () {
      expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
      expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
      yield* write(
        `${fixture.sourceDirectory}/skills/tack-user-resources/SKILL.md`,
        bareSkillText("tack-user-resources"),
      );
      return yield* use(fixture);
    }),
  );

it.layer(LiveTestLayer)("a skill named like a skill Tack generates", (test) => {
  test.effect("stops every command that links before it plans, and writes nothing", () =>
    withTakenName((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const clean = yield* seedSource(path.join(path.dirname(fixture.sourceDirectory), "clean"), {
          "tack.yaml": declare("clean", "skills: [{path: skills}]"),
          "skills/lint/SKILL.md": bareSkillText("lint"),
        });
        const other = path.join(path.dirname(fixture.sourceDirectory), "other");
        yield* fs.makeDirectory(other);
        yield* runGit(other, ["init", "-q"]);
        const stateFile = path.join(fixture.stateDirectory, "state.json");
        const skills = path.join(fixture.primaryRoot, ".claude", "skills");
        const before = {
          state: yield* fs.readFileString(stateFile),
          links: yield* fs.readDirectory(skills),
        };
        for (const command of [
          ["sync"],
          ["sync", "--all", "--apply"],
          ["adapter", "enable", "codex", "--apply"],
          ["extension", "disable", "docs"],
          ["init"],
          ["source", "add", clean, "--apply"],
          ["project", "add", "other", "--repository-cwd", other, "--apply"],
          ["project", "rename", "workspace", "renamed", "--apply"],
        ]) {
          const run = yield* hostTack(fixture, command);
          expect(run.exitCode, command.join(" ")).toBe(2);
          expect(decodeEnvelope(run.stdout)).toMatchObject({
            classification: "invalid-configuration",
            diagnostics: [
              { code: "resource-name-taken", message: takenName(fixture), severity: "error" },
            ],
            next: [`tack source check ${fixture.sourceDirectory}`],
          });
          // Each refuses before it writes: no setting, registration or rename, and no link.
          expect(yield* fs.readFileString(stateFile), command.join(" ")).toBe(before.state);
          expect(yield* fs.readDirectory(skills), command.join(" ")).toEqual(before.links);
        }
      }),
    ),
  );

  test.effect("is an error each read-only command reports beside the rest, and exits 1", () =>
    withTakenName((fixture) =>
      Effect.gen(function* () {
        for (const command of [["status", "--all"], ["catalog"], ["source"]]) {
          const run = yield* hostTack(fixture, command);
          expect(run.exitCode, command.join(" ")).toBe(1);
          const envelope = decodeEnvelope(run.stdout);
          // The report itself is whole: it still lists what it lists without the skill.
          expect(envelope.result, command.join(" ")).not.toBeNull();
          expect(
            envelope.diagnostics.filter(({ code }) => code === "resource-name-taken"),
            command.join(" "),
          ).toEqual([
            expect.objectContaining({
              code: "resource-name-taken",
              message: takenName(fixture),
              severity: "error",
            }),
          ]);
        }
        // The text summaries count it apart from quarantined candidates, never call the sources
        // healthy, and suggest the check its error names, not the sync it stops, even for a link
        // that is missing.
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.remove(path.join(fixture.primaryRoot, ".claude", "skills", "valid"));
        const status = (yield* humanTack(fixture, ["status", "--all"])).replaceAll(/\s+/g, " ");
        expect(status).toContain("1 skill with a generated skill's name");
        expect(status).toContain("1 needs attention");
        expect(status).not.toContain("all healthy");
        expect(status).not.toContain("quarantined");
        expect(status).not.toContain("tack sync");
        expect(status).toContain("Next tack source check");
        const sources = (yield* humanTack(fixture, ["source"])).replaceAll(/\s+/g, " ");
        expect(sources).toContain("1 skill with a generated skill's name");
        expect(sources).not.toContain("all healthy");
        const check = yield* hostTack(fixture, ["source", "check", fixture.sourceDirectory]);
        expect(check.exitCode).toBe(1);
        expect(decodeEnvelope(check.stdout).result).toMatchObject({
          findings: [
            { code: "resource-name-taken", message: takenName(fixture), severity: "error" },
          ],
        });
        const doctor = yield* hostTack(fixture, ["doctor"]);
        expect(doctor.exitCode).toBe(1);
        expect(decodeEnvelope(doctor.stdout).diagnostics).toContainEqual(
          expect.objectContaining({
            code: "doctor-check-failed",
            details: { check: "sources" },
            message: takenName(fixture),
            severity: "error",
          }),
        );
      }),
    ),
  );

  test.effect("is still refused by a check of a path when the state cannot be read", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const vendor = yield* seedSource(
          path.join(path.dirname(fixture.sourceDirectory), "vendor"),
          {
            "tack.yaml": declare("vendor", "skills: [{path: skills}]"),
            "skills/tack-guidance-tk/SKILL.md": bareSkillText("tack-guidance-tk"),
          },
        );
        yield* fs.writeFileString(path.join(fixture.stateDirectory, "state.json"), "{");
        const run = yield* hostTack(fixture, ["source", "check", vendor]);
        expect(run.exitCode).toBe(1);
        const envelope = decodeEnvelope(run.stdout);
        expect(envelope).toMatchObject({
          classification: "domain",
          diagnostics: [
            {
              code: "check-state-unreadable",
              details: { causes: ["state-corrupt"] },
              severity: "warning",
            },
          ],
        });
        expect(envelope.result).toMatchObject({
          findings: [
            {
              code: "resource-name-taken",
              message: expect.stringContaining(
                "has the name of the skill Tack generates for the guidance of the source tack",
              ),
            },
          ],
        });
      }),
    ),
  );
});
