import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { addAgentSource, hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("claude agents", (agentIt) => {
  agentIt.effect(
    "links a picked agent into Claude Code's agents folder and tells which adapters skip it",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const team = yield* addAgentSource(world);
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
          const preview = yield* humanTack(world, ["adapter", "enable", "claude", "codex"]);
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
            (yield* humanTack(world, ["sync", "--project", "workspace"])).replaceAll(/\s+/gu, " "),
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
