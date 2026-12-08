import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { agentText } from "#test/support/source-tree.ts";
import { addAgentSource, hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("agent catalog", (agentIt) => {
  agentIt.effect(
    "catalogs a declared agent file and refuses one whose name differs from its filename",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          // critic.md names itself reviewer, so its name does not match its filename.
          yield* addAgentSource(world, { "agents/critic.md": agentText("reviewer") });
          const catalog = yield* hostTack(world, ["catalog", "--kind", "agent"]);
          expect(catalog.exitCode).not.toBe(0);
          expect(JSON.parse(catalog.stdout)).toMatchObject({
            result: {
              resources: [
                {
                  kind: "agent",
                  address: { kind: "agent", name: "reviewer" },
                  description: "The reviewer agent",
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
          expect(yield* humanTack(world, ["catalog", "--kind", "agent"])).toContain(
            "team:agent:reviewer",
          );
        }),
      ),
  );
});
