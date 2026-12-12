import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, bareSkillText, declare, seedSource, write } from "#test/support/source-tree.ts";
import { hostTack, withTackWorld } from "#test/support/tack-world.ts";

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
    "taken by a later edit does not refuse the source added again, which reports it as a sync does",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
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
            expect(again.classification, apply.join(" ")).not.toBe("invalid-configuration");
            expect(again.diagnostics.map(({ code }) => code)).not.toContain("resource-name-taken");
          }
          // A check of it, as of any registered source, leaves the later clash to sync.
          const checked = decodeEnvelope(
            (yield* hostTack(fixture, ["source", "check", later])).stdout,
          );
          expect(JSON.stringify(checked.result)).not.toContain("resource-name-taken");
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
