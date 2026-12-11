import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { hookText } from "#test/support/source-tree.ts";
import { addHookSource, hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("hook catalog", (hookIt) => {
  hookIt.effect(
    "catalogs a declared hook file, opt-in, and quarantines a bad name and a bad file",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          yield* addHookSource(world, {
            "hooks/Not A Name.json": hookText("lint"),
            "hooks/broken.json": "{",
          });
          const catalog = yield* hostTack(world, ["catalog", "--kind", "hook", "--details"]);
          expect(catalog.exitCode).not.toBe(0);
          expect(JSON.parse(catalog.stdout)).toMatchObject({
            result: {
              resources: [
                {
                  kind: "hook",
                  address: { kind: "hook", name: "review-batches" },
                  activation: "opt-in",
                  hooks: {
                    UserPromptSubmit: [{ hooks: [{ type: "command", command: "tack-review" }] }],
                  },
                },
              ],
              issues: [
                {
                  code: "hook-file-invalid",
                  subject: { address: { kind: "hook", name: "broken" } },
                },
                { code: "hook-name-invalid", subject: { candidateKind: "hook" } },
              ],
            },
          });
          expect(yield* humanTack(world, ["catalog", "--kind", "hook"])).toContain(
            "team:hook:review-batches",
          );
        }),
      ),
  );
});
