import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, bareSkillText, declare, seedSource } from "#test/support/source-tree.ts";
import { hostTack, withTackWorld } from "#test/support/tack-world.ts";

/** The message of a resource refused because another of its kind holds its name. */
const taken = (
  kind: "skill" | "agent",
  name: string,
  added: { readonly source: string; readonly path: string },
  holder: { readonly source: string; readonly path: string },
) =>
  `The ${kind} ${name} of the source ${added.source} at ${added.path} has the name of the ${kind} ${name} of the source ${holder.source} at ${holder.path}. Each skill or agent name is unique across Tack's sources: rename one of them.`;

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
          expect(decodeEnvelope(refused.stdout).diagnostics).toMatchObject([
            {
              code: "resource-name-taken",
              message: expect.stringMatching(
                /^The skill use-tack of the source mine at .+ has the name of the skill use-tack of the source tack at /,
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
