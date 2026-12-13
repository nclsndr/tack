import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, bareSkillText, declare, seedSource, write } from "#test/support/source-tree.ts";
import { hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";

/** The message of a resource refused because another of its kind holds its name. */
const taken = (
  kind: "skill" | "agent",
  name: string,
  added: { readonly source: string; readonly path: string },
  holder: { readonly source: string; readonly path: string },
) =>
  `The ${kind} ${name} of the source ${added.source} at ${added.path} has the name of the ${kind} ${name} of the source ${holder.source} at ${holder.path}. Each skill or agent name is unique across Tack's sources and the skills Tack generates. Rename one of them.`;

it.layer(LiveTestLayer)("a skill or agent name", (test) => {
  test.effect(
    "is unique across the sources: source add refuses a skill or agent another source holds, with or without --config, writing nothing",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const world = yield* fs.realPath(fixture.sourceDirectory);
          const parent = path.dirname(fixture.sourceDirectory);
          const helpers = yield* seedSource(path.join(parent, "helpers"), {
            "tack.yaml": declare("helpers", "agents: [{path: agents}]"),
            "agents/release.md": agentText("release"),
          });
          expectSuccess(yield* hostTack(fixture, ["source", "add", helpers, "--apply"]));
          const files = {
            "skills/valid/SKILL.md": bareSkillText("valid"),
            "agents/release.md": agentText("release"),
            // A skill and an agent of one name are of two kinds, so neither holds the other's.
            "skills/release/SKILL.md": bareSkillText("release"),
          };
          const kit = yield* seedSource(path.join(parent, "kit"), {
            "tack.yaml": declare("kit", "skills: [{path: skills}]", "agents: [{path: agents}]"),
            ...files,
          });
          const bare = yield* seedSource(path.join(parent, "bare"), files);
          const scaffold = [
            bare,
            "--config",
            JSON.stringify({
              version: 1,
              name: "kit",
              skills: [{ path: "skills" }],
              agents: [{ path: "agents" }],
            }),
          ];
          const stateFile = path.join(fixture.stateDirectory, "state.json");
          const before = yield* fs.readFileString(stateFile);
          for (const [folder, operands] of [
            [kit, [kit]],
            [kit, [kit, "--apply"]],
            [bare, scaffold],
            [bare, [...scaffold, "--apply"]],
          ] as const) {
            const refused = yield* hostTack(fixture, ["source", "add", ...operands]);
            expect(refused.exitCode, operands.join(" ")).toBe(2);
            expect(decodeEnvelope(refused.stdout), operands.join(" ")).toMatchObject({
              classification: "invalid-configuration",
              // One error each, in the catalog's order of paths.
              diagnostics: [
                {
                  code: "resource-name-taken",
                  severity: "error",
                  message: taken(
                    "agent",
                    "release",
                    { source: "kit", path: path.join(folder, "agents", "release.md") },
                    { source: "helpers", path: path.join(helpers, "agents", "release.md") },
                  ),
                },
                {
                  code: "resource-name-taken",
                  severity: "error",
                  message: taken(
                    "skill",
                    "valid",
                    { source: "kit", path: path.join(folder, "skills", "valid") },
                    { source: "source", path: path.join(world, "skills", "valid") },
                  ),
                },
              ],
            });
          }
          expect(yield* fs.readFileString(stateFile)).toBe(before);
          expect(yield* fs.exists(path.join(bare, "tack.yaml"))).toBe(false);
          // source check reports what source add refuses, as it reads the state.
          const checked = yield* hostTack(fixture, ["source", "check", kit]);
          expect(checked.exitCode).toBe(1);
          expect(
            Schema.decodeUnknownSync(
              Schema.Struct({
                findings: Schema.Array(
                  Schema.Struct({ code: Schema.String, message: Schema.String }),
                ),
              }),
            )(decodeEnvelope(checked.stdout).result).findings.filter(
              ({ code }) => code === "resource-name-taken",
            ),
          ).toEqual([
            {
              code: "resource-name-taken",
              message: taken(
                "agent",
                "release",
                { source: "kit", path: path.join(kit, "agents", "release.md") },
                { source: "helpers", path: path.join(helpers, "agents", "release.md") },
              ),
            },
            {
              code: "resource-name-taken",
              message: taken(
                "skill",
                "valid",
                { source: "kit", path: path.join(kit, "skills", "valid") },
                { source: "source", path: path.join(world, "skills", "valid") },
              ),
            },
          ]);
        }),
      ),
  );

  test.effect(
    "taken by a later edit is an error that every command reading the sources reports, naming both sides, and the source added again is not refused",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const world = yield* fs.realPath(fixture.sourceDirectory);
          const later = yield* seedSource(
            path.join(path.dirname(fixture.sourceDirectory), "later"),
            {
              "tack.yaml": declare("later", "skills: [{path: skills}]"),
              "skills/lint/SKILL.md": bareSkillText("lint"),
            },
          );
          expectSuccess(yield* hostTack(fixture, ["source", "add", later, "--apply"]));
          // A later edit gives it the world source's skill name.
          yield* write(`${later}/skills/valid/SKILL.md`, bareSkillText("valid"));
          for (const apply of [[], ["--apply"]]) {
            const again = decodeEnvelope(
              (yield* hostTack(fixture, ["source", "add", later, ...apply])).stdout,
            );
            // Not refused: its check reports the clash, as source check does.
            expect(again.classification, apply.join(" ")).not.toBe("invalid-configuration");
          }
          const laterSkill = path.join(later, "skills", "valid");
          const worldSkill = path.join(world, "skills", "valid");
          // A check of either source reports it on its own skill, naming the other.
          for (const [folder, message] of [
            [
              later,
              taken(
                "skill",
                "valid",
                { source: "later", path: laterSkill },
                { source: "source", path: worldSkill },
              ),
            ],
            [
              world,
              taken(
                "skill",
                "valid",
                { source: "source", path: worldSkill },
                { source: "later", path: laterSkill },
              ),
            ],
          ] as const) {
            const checked = yield* hostTack(fixture, ["source", "check", folder]);
            expect(checked.exitCode, folder).toBe(1);
            expect(decodeEnvelope(checked.stdout).result, folder).toMatchObject({
              findings: [{ code: "resource-name-taken", severity: "error", message }],
            });
          }
          // source, catalog and status report one error each and exit 1; doctor fails its check.
          // The source whose folder sorts first holds the name, as neither is built in.
          const shared = taken(
            "skill",
            "valid",
            { source: "source", path: worldSkill },
            { source: "later", path: laterSkill },
          );
          for (const command of [["source"], ["catalog"], ["status"]]) {
            const run = yield* hostTack(fixture, command);
            expect(run.exitCode, command.join(" ")).toBe(1);
            expect(
              decodeEnvelope(run.stdout).diagnostics.filter(
                ({ code }) => code === "resource-name-taken",
              ),
              command.join(" "),
            ).toEqual([expect.objectContaining({ severity: "error", message: shared })]);
          }
          const doctor = yield* hostTack(fixture, ["doctor"]);
          expect(doctor.exitCode).toBe(1);
          expect(
            Schema.decodeUnknownSync(DoctorReportSchema)(
              decodeEnvelope(doctor.stdout).result,
            ).checks.find(({ id }) => id === "sources"),
          ).toMatchObject({ outcome: "failed", message: shared });
          // No summary calls the sources healthy while it stands.
          for (const command of [["source"], ["status"]]) {
            const text = (yield* humanTack(fixture, command)).replaceAll(/\s+/g, " ");
            expect(text, command.join(" ")).toContain("1 taken name");
            expect(text, command.join(" ")).not.toContain("all healthy");
          }
          // Nor does the source list count or mark the source whose skill takes the name.
          const listed = (yield* humanTack(fixture, ["source"])).split("\n");
          const row = listed.findIndex((line) => line.trimEnd().endsWith(world));
          expect(listed[row]?.trimStart().startsWith("✗"), listed[row]).toBe(true);
          expect(listed[row + 1]?.replaceAll(/\s+/g, " ")).toContain("status name taken");
          const sources = decodeEnvelope((yield* hostTack(fixture, ["source"])).stdout).result;
          const healthy = Schema.decodeUnknownSync(
            Schema.Struct({ sources: Schema.Array(Schema.Struct({ status: Schema.String })) }),
          )(sources).sources.filter(({ status }) => status === "healthy").length;
          expect(listed.join(" ")).toContain(`${healthy - 1} healthy · 1 taken name`);
        }),
      ),
  );

  test.effect("is checked across the folders one source check names, as across the state", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const beside = (name: string) => path.join(path.dirname(fixture.sourceDirectory), name);
        const one = yield* seedSource(beside("one"), {
          "tack.yaml": declare("one", "skills: [{path: skills}]", "agents: [{path: agents}]"),
          "skills/audit/SKILL.md": bareSkillText("audit"),
          "agents/helper.md": agentText("helper"),
        });
        const two = yield* seedSource(beside("two"), {
          "tack.yaml": declare("two", "skills: [{path: skills}]", "agents: [{path: agents}]"),
          "skills/audit/SKILL.md": bareSkillText("audit"),
          "agents/helper.md": agentText("helper"),
        });
        // Alone, each folder passes.
        for (const folder of [one, two])
          expect((yield* hostTack(fixture, ["source", "check", folder])).exitCode).toBe(0);
        const checked = yield* hostTack(fixture, ["source", "check", one, two]);
        expect(checked.exitCode).toBe(1);
        expect(
          Schema.decodeUnknownSync(
            Schema.Struct({
              findings: Schema.Array(
                Schema.Struct({ code: Schema.String, message: Schema.String }),
              ),
            }),
          )(decodeEnvelope(checked.stdout).result).findings.filter(
            ({ code }) => code === "resource-name-taken",
          ),
        ).toEqual(
          [
            ["agent", "helper", "agents/helper.md", one, "one", two, "two"],
            ["skill", "audit", "skills/audit", one, "one", two, "two"],
            ["agent", "helper", "agents/helper.md", two, "two", one, "one"],
            ["skill", "audit", "skills/audit", two, "two", one, "one"],
          ].map(([kind, name, file, folder, label, other, otherLabel]) => ({
            code: "resource-name-taken",
            message: taken(
              kind === "agent" ? "agent" : "skill",
              name ?? "",
              { source: label ?? "", path: path.join(folder ?? "", file ?? "") },
              { source: otherLabel ?? "", path: path.join(other ?? "", file ?? "") },
            ),
          })),
        );
      }),
    ),
  );

  test.effect(
    "and the label are checked by source relocate as by source add, before it writes anything",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const beside = (name: string) => path.join(path.dirname(fixture.sourceDirectory), name);
          const kit = yield* seedSource(beside("kit"), {
            "tack.yaml": declare("kit", "skills: [{path: skills}]"),
            "skills/lint/SKILL.md": bareSkillText("lint"),
          });
          expectSuccess(yield* hostTack(fixture, ["source", "add", kit, "--apply"]));
          const stateFile = path.join(fixture.stateDirectory, "state.json");
          const before = yield* fs.readFileString(stateFile);
          // A folder whose skill the world source holds, one named like the world source, and
          // one with a skill named like the skill Tack generates for the user.
          const takesSkill = yield* seedSource(beside("takes-skill"), {
            "tack.yaml": declare("kit", "skills: [{path: skills}]"),
            "skills/valid/SKILL.md": bareSkillText("valid"),
          });
          const takesLabel = yield* seedSource(beside("takes-label"), {
            "tack.yaml": declare("source", "skills: [{path: skills}]"),
            "skills/lint/SKILL.md": bareSkillText("lint"),
          });
          const takesGenerated = yield* seedSource(beside("takes-generated"), {
            "tack.yaml": declare("kit", "skills: [{path: skills}]"),
            "skills/tack-user-resources/SKILL.md": bareSkillText("tack-user-resources"),
          });
          for (const [folder, code] of [
            [takesSkill, "resource-name-taken"],
            [takesLabel, "source-name-taken"],
            [takesGenerated, "resource-name-taken"],
          ] as const) {
            const refused = yield* hostTack(fixture, ["source", "relocate", "kit", folder]);
            expect(refused.exitCode, folder).toBe(2);
            expect(decodeEnvelope(refused.stdout), folder).toMatchObject({
              classification: "invalid-configuration",
              diagnostics: [{ code }],
            });
            expect(yield* fs.readFileString(stateFile), folder).toBe(before);
          }
          // Its own skills move with it, so a folder that keeps them relocates.
          const moved = yield* seedSource(beside("moved"), {
            "tack.yaml": declare("kit", "skills: [{path: skills}]"),
            "skills/lint/SKILL.md": bareSkillText("lint"),
          });
          expect(
            expectSuccess(yield* hostTack(fixture, ["source", "relocate", "kit", moved])).applied,
          ).toMatchObject({ relocated: true });
          // A relocation to the folder it is registered at changes nothing, as a source added again.
          expect(
            expectSuccess(yield* hostTack(fixture, ["source", "relocate", "kit", moved])).applied,
          ).toMatchObject({ relocated: false });
        }),
      ),
  );

  test.effect(
    "is held by a built-in skill too, and by another skill of the source being added",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const parent = path.dirname(fixture.sourceDirectory);
          const builtin = yield* seedSource(path.join(parent, "builtin"), {
            "tack.yaml": declare("mine", "skills: [{path: skills}]"),
            "skills/use-tack/SKILL.md": bareSkillText("use-tack"),
          });
          const refused = yield* hostTack(fixture, ["source", "add", builtin]);
          expect(refused.exitCode).toBe(2);
          // The fix names only the skill of the source being added: a built-in one cannot change.
          const own = path.join(builtin, "skills", "use-tack");
          expect(decodeEnvelope(refused.stdout).diagnostics).toMatchObject([
            {
              code: "resource-name-taken",
              message: expect.stringMatching(
                new RegExp(
                  `^The skill use-tack of the source mine at ${own} has the name of the skill use-tack of the built-in source tack at .+\\. Rename the skill use-tack of the source mine at ${own}: its folder and the name in its SKILL\\.md\\.$`,
                ),
              ),
            },
          ]);
          // Two skills, or two agents, of one name in one source: the second is refused against
          // the first.
          const twice = yield* seedSource(path.join(parent, "twice"), {
            "tack.yaml": declare(
              "twice",
              "skills: [{path: one}, {path: two}]",
              "agents: [{path: one-agents}, {path: two-agents}]",
            ),
            "one/review/SKILL.md": bareSkillText("review"),
            "two/review/SKILL.md": bareSkillText("review"),
            "one-agents/helper.md": agentText("helper"),
            "two-agents/helper.md": agentText("helper"),
          });
          const doubled = yield* hostTack(fixture, ["source", "add", twice, "--apply"]);
          expect(doubled.exitCode).toBe(2);
          expect(decodeEnvelope(doubled.stdout).diagnostics).toEqual(
            expect.arrayContaining(
              [
                taken(
                  "skill",
                  "review",
                  { source: "twice", path: path.join(twice, "two", "review") },
                  { source: "twice", path: path.join(twice, "one", "review") },
                ),
                taken(
                  "agent",
                  "helper",
                  { source: "twice", path: path.join(twice, "two-agents", "helper.md") },
                  { source: "twice", path: path.join(twice, "one-agents", "helper.md") },
                ),
              ].map((message) => expect.objectContaining({ code: "resource-name-taken", message })),
            ),
          );
          expect(decodeEnvelope(doubled.stdout).diagnostics).toHaveLength(2);
          // Once renamed, it registers.
          const renamed = yield* seedSource(path.join(parent, "renamed"), {
            "tack.yaml": declare("renamed", "skills: [{path: skills}]"),
            "skills/use-tack-well/SKILL.md": bareSkillText("use-tack-well"),
          });
          expectSuccess(yield* hostTack(fixture, ["source", "add", renamed, "--apply"]));
        }),
      ),
  );
});

it.layer(LiveTestLayer)("an agent description", (test) => {
  test.effect(
    "takes the 1,024 characters of a skill's, and source check and source add report one past them as a skill's",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const agents = (length: number) =>
            seedSource(path.join(path.dirname(fixture.sourceDirectory), `agents-${length}`), {
              "tack.yaml": declare(`agents-${length}`, "agents: [{path: agents}]"),
              "agents/writer.md": agentText("writer", { description: "d".repeat(length) }),
            });
          const at = yield* agents(1024);
          const past = yield* agents(1025);
          expect((yield* hostTack(fixture, ["source", "check", at])).exitCode).toBe(0);
          expect(
            decodeEnvelope(
              (yield* hostTack(fixture, ["source", "add", at])).stdout,
            ).diagnostics.map(({ code }) => code),
          ).not.toContain("agent-frontmatter-invalid");
          const checked = yield* hostTack(fixture, ["source", "check", past]);
          expect(checked.exitCode).toBe(1);
          const invalid = {
            code: "agent-frontmatter-invalid",
            severity: "error",
            message: expect.stringContaining("a description of 1 to 1024 characters"),
          };
          expect(decodeEnvelope(checked.stdout).result).toMatchObject({ findings: [invalid] });
          // As for a skill: the preview reports it, and the agent is never linked.
          expect(
            decodeEnvelope((yield* hostTack(fixture, ["source", "add", past])).stdout).diagnostics,
          ).toContainEqual(expect.objectContaining(invalid));
        }),
      ),
  );
});
