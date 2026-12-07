import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expectSuccess } from "#test/support/envelope.ts";
import { runTackInProcess } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText, seedSource } from "#test/support/source-tree.ts";
import { hostTack, withTackWorld, type TackWorld } from "#test/support/tack-world.ts";

/** An agent file whose frontmatter names it `name`. */
/** A reviewer agent named `name`, with a key that belongs to Claude Code. */
const reviewerText = (name: string) =>
  agentText(name, {
    description: "Reviews a change before it merges",
    frontmatter: "tools: Read, Grep\n",
  });

/**
 * Registers a `team` source that declares a folder of agents holding `reviewer.md`, and
 * any other files given, such as one whose name does not match its filename.
 */
const teamSource = Effect.fnUntraced(function* (
  world: TackWorld,
  others: Readonly<Record<string, string>> = {},
) {
  const path = yield* Path.Path;
  const team = yield* seedSource(path.join(path.dirname(world.sourceDirectory), "team"), {
    "tack.yaml": "version: 1\nname: team\nagents: [{path: agents}]\n",
    "agents/reviewer.md": reviewerText("reviewer"),
    ...others,
  });
  expectSuccess(yield* hostTack(world, ["source", "add", team, "--apply"]));
  return team;
});

/** Runs Tack in process for its human output. */
const human = (world: TackWorld, args: ReadonlyArray<string>) =>
  runTackInProcess(args, {
    cwd: world.primaryRoot,
    home: world.homeDirectory,
    state: world.stateDirectory,
  }).pipe(Effect.map(({ stdout }) => stdout));

it.layer(LiveTestLayer)("agents", (agentIt) => {
  agentIt.effect(
    "catalogs a declared agent file and refuses one whose name differs from its filename",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          // critic.md names itself reviewer, so its name does not match its filename.
          yield* teamSource(world, { "agents/critic.md": reviewerText("reviewer") });
          const catalog = yield* hostTack(world, ["catalog", "--kind", "agent"]);
          expect(catalog.exitCode).not.toBe(0);
          expect(JSON.parse(catalog.stdout)).toMatchObject({
            result: {
              resources: [
                {
                  kind: "agent",
                  address: { kind: "agent", name: "reviewer" },
                  description: "Reviews a change before it merges",
                },
              ],
              issues: [
                {
                  code: "agent-name-mismatch",
                  subject: { _tag: "resource", candidateKind: "agent", field: "name" },
                },
              ],
            },
          });
          expect(yield* human(world, ["catalog", "--kind", "agent"])).toContain(
            "team:agent:reviewer",
          );
        }),
      ),
  );

  agentIt.effect(
    "links a picked agent into Claude Code's agents folder and tells which adapters skip it",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const team = yield* teamSource(world);
          // With no adapter enabled yet, the pick saves the selection and links nothing.
          expectSuccess(
            yield* hostTack(world, [
              "pick",
              "include",
              "team:agent:reviewer",
              "--project",
              "workspace",
            ]),
          );
          const preview = yield* human(world, ["adapter", "enable", "claude", "codex"]);
          expect(preview).toMatch(/create +\.claude\/agents\/reviewer\.md +agent team:reviewer/u);
          expect(preview.replaceAll(/\s+/gu, " ")).toContain(
            "Agents reach claude only: Tack does not link agents for codex.",
          );
          expectSuccess(
            yield* hostTack(world, ["adapter", "enable", "claude", "codex", "--apply"]),
          );
          const projectLink = path.join(world.primaryRoot, ".claude", "agents", "reviewer.md");
          const linkText = yield* fs.readLink(projectLink);
          expect(path.isAbsolute(linkText)).toBe(false);
          expect(yield* fs.realPath(projectLink)).toBe(
            yield* fs.realPath(path.join(team, "agents", "reviewer.md")),
          );
          expect(yield* fs.exists(path.join(world.primaryRoot, ".agents", "agents"))).toBe(false);

          const status = expectSuccess(
            yield* hostTack(world, ["status", "--project", "workspace"]),
          );
          expect(status.result).toMatchObject({
            namespaces: [
              {
                undelivered: [
                  {
                    adapter: "codex",
                    address: { kind: "agent", name: "reviewer" },
                    reason: "capability-unsupported",
                  },
                ],
              },
            ],
          });

          expect(
            (yield* human(world, ["sync", "--project", "workspace"])).replaceAll(/\s+/gu, " "),
          ).toContain("Everything is up to date.");

          expectSuccess(
            yield* hostTack(world, ["pick", "include", "team:agent:reviewer", "--user"]),
          );
          expectSuccess(yield* hostTack(world, ["sync", "--user", "--apply"]));
          expect(
            yield* fs.realPath(path.join(world.homeDirectory, ".claude", "agents", "reviewer.md")),
          ).toBe(yield* fs.realPath(path.join(team, "agents", "reviewer.md")));
        }),
      ),
  );
});
