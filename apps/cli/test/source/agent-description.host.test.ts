import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { DoctorReportSchema } from "../../src/domain/doctor/doctor-schema.ts";
import { agentSkillLimits } from "../../src/domain/sources/catalog-schema.ts";
import { userResourcesSkillDescription } from "../../src/domain/generated/user-resources-skill.ts";
import { partsOf } from "../../src/domain/generated/skill-text.test-support.ts";
import { enableAdapters } from "../../src/features/reconciliation/adapter.test-support.ts";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, declare, seedSource } from "#test/support/source-tree.ts";
import { addAgentSource, hostTack, withTackWorld } from "#test/support/tack-world.ts";

/** The diagnostic about the agent `name` whose description has `length` characters. */
const longDescription = (name: string, length: number) =>
  expect.objectContaining({
    code: "agent-description-long",
    severity: "warning",
    message: expect.stringMatching(
      new RegExp(`^The agent ${name} at .+ has a description of ${length} characters, `, "u"),
    ),
    details: expect.objectContaining({ agent: name, field: "description" }),
  });

it.layer(LiveTestLayer)("an agent description", (test) => {
  test.effect(
    "takes the 1,024 characters of a skill's, and source check and source add warn about one past them and register it",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const agents = (length: number) =>
            seedSource(path.join(path.dirname(fixture.sourceDirectory), `agents-${length}`), {
              "tack.yaml": declare(`agents-${length}`, "agents: [{path: agents}]"),
              "agents/writer.md": agentText("writer", { description: "d".repeat(length) }),
            });
          const at = yield* agents(agentSkillLimits.description);
          const past = yield* agents(agentSkillLimits.description + 1);
          const atCheck = yield* hostTack(fixture, ["source", "check", at]);
          expect(atCheck.exitCode).toBe(0);
          const counted = { checks: [{ details: expect.arrayContaining(["agent: 1"]) }] };
          expect(decodeEnvelope(atCheck.stdout).result).toMatchObject({ ...counted, findings: [] });
          // One past it is a warning in the agent's own file, never an error: the check passes.
          const checked = yield* hostTack(fixture, ["source", "check", past]);
          expect(checked.exitCode).toBe(0);
          const warning = {
            code: "agent-description-long",
            severity: "warning",
            field: "description",
            file: path.join(past, "agents", "writer.md"),
            message: expect.stringContaining(
              `has a description of ${agentSkillLimits.description + 1} characters, over the ${agentSkillLimits.description} of a skill description.`,
            ),
          };
          expect(decodeEnvelope(checked.stdout).result).toMatchObject({
            ...counted,
            findings: [warning],
          });
          // source add warns in its preview and its application, and registers the agent.
          for (const apply of [[], ["--apply"]]) {
            const added = decodeEnvelope(
              (yield* hostTack(fixture, ["source", "add", past, ...apply])).stdout,
            );
            expect(added.classification, apply.join(" ")).not.toBe("invalid-configuration");
            expect(JSON.stringify(added), apply.join(" ")).toContain("agent-description-long");
          }
          const catalog = decodeEnvelope(
            (yield* hostTack(fixture, ["catalog", "--kind", "agent"])).stdout,
          );
          expect(catalog.result).toMatchObject({
            resources: [{ kind: "agent", address: { kind: "agent", name: "writer" } }],
          });
        }),
      ),
  );

  test.effect(
    "past them in a source a sync linked keeps its link at the next sync, and every command that reads the sources warns",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* enableAdapters(fixture.options, ["claude"]);
          const team = yield* addAgentSource(fixture, { "agents/writer.md": agentText("writer") });
          expectSuccess(
            yield* hostTack(fixture, [
              "pick",
              "include",
              "team:agent:writer",
              "--project",
              "workspace",
            ]),
          );
          const link = path.join(fixture.primaryRoot, ".claude", "agents", "writer.md");
          expect(yield* fs.exists(link)).toBe(true);
          // The state holds the agent's link as a release that took any description wrote it, as
          // the description is no part of the state: a later edit, or that release, gives it more
          // characters than a skill's description takes.
          const length = agentSkillLimits.description + 146;
          yield* fs.writeFileString(
            path.join(team, "agents", "writer.md"),
            agentText("writer", { description: "d".repeat(length) }),
          );
          const warned = longDescription("writer", length);
          for (const command of [
            ["sync", "--project", "workspace"],
            ["sync", "--project", "workspace", "--apply"],
            ["status"],
          ]) {
            const outcome = yield* hostTack(fixture, command);
            expect(outcome.exitCode, command.join(" ")).toBe(0);
            expect(decodeEnvelope(outcome.stdout).diagnostics, command.join(" ")).toContainEqual(
              warned,
            );
          }
          expect(yield* fs.realPath(link)).toBe(
            yield* fs.realPath(path.join(team, "agents", "writer.md")),
          );
          expect(
            decodeEnvelope((yield* hostTack(fixture, ["source"])).stdout).result,
          ).toMatchObject({
            sources: expect.arrayContaining([
              expect.objectContaining({
                status: "healthy",
                warnings: [expect.objectContaining({ code: "agent-description-long" })],
              }),
            ]),
          });
          // Linked for the user, it is linked too, and the user's resources skill quotes the whole
          // description in its body, which has no limit, under its own fixed description.
          expectSuccess(
            yield* hostTack(fixture, ["pick", "include", "team:agent:writer", "--user"]),
          );
          expect(
            decodeEnvelope((yield* hostTack(fixture, ["sync", "--user", "--apply"])).stdout)
              .diagnostics,
          ).toContainEqual(warned);
          const home = path.join(fixture.homeDirectory, ".claude");
          expect(yield* fs.exists(path.join(home, "agents", "writer.md"))).toBe(true);
          const resources = partsOf(
            yield* fs.readFileString(path.join(home, "skills", "tack-user-resources", "SKILL.md")),
          );
          expect(resources.body).toContain(`\n- \`writer\` (agent): ${"d".repeat(length)}\n`);
          expect(resources.frontmatter).toMatchObject({
            description: userResourcesSkillDescription,
          });
          const doctor = decodeEnvelope((yield* hostTack(fixture, ["doctor"])).stdout);
          const { checks } = Schema.decodeUnknownSync(DoctorReportSchema)(doctor.result);
          expect(checks.find(({ id }) => id === "sources")).toMatchObject({
            outcome: "warning",
            message: `1 length warning in 1 source, which tack source check details: ${team} (agent writer description too long).`,
          });
        }),
      ),
  );
});
