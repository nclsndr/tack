import { expect, it } from "@effect/vitest";
import { RunResultSchema } from "@tackup/definitions";
import { scriptText } from "@tackup/test-kit/texts";
import { Effect, Path, Schema } from "effect";
import { applyBundle } from "#test/support/bundle-revisions.ts";
import { decodeEnvelope, expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { declare, seedSource } from "#test/support/source-tree.ts";
import { hostTack, spawnTack, withTackWorld } from "#test/support/tack-world.ts";

const decodeRun = Schema.decodeUnknownSync(RunResultSchema);

it.layer(LiveTestLayer)("a script in a bundle that declares it needs no package", (test) => {
  test.effect(
    "exports, applies where its source is unknown, and runs; another package refuses the export",
    () =>
      withTackWorld((world) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const beside = path.dirname(world.sourceDirectory);
          const tools = yield* seedSource(path.join(beside, "tools"), {
            "tack.yaml": declare(
              "tools",
              "scripts:",
              "  - {name: report, path: report.ts, description: Report}",
              "  - {name: pad, path: pad.ts, description: Pad}",
              "profiles: [{name: ci, path: ci.yaml}, {name: padded, path: padded.yaml}]",
              "bundle-support:",
              "  - {kind: script, name: report, complete: true, files: [helper.ts], prerequisites: [], package: none}",
              "  - {kind: script, name: pad, complete: true, files: [], prerequisites: [], package: none}",
            ),
            "ci.yaml": "version: 1\nname: ci\nmembers: [tools:script:report]\n",
            "padded.yaml": "version: 1\nname: padded\nmembers: [tools:script:pad]\n",
            "helper.ts": 'export const subject = "bundle";\n',
            "report.ts": `import { subject } from "./helper.ts"; ${scriptText("return { from: subject };")}`,
            "pad.ts": `import pad from "left-pad"; ${scriptText("return pad;")}`,
          });
          expectSuccess(yield* hostTack(world, ["source", "add", tools, "--apply"]));

          const padded = path.join(beside, "padded.tar.gz");
          const refused = yield* hostTack(world, [
            "bundle",
            "export",
            "tools:padded",
            padded,
            "--apply",
          ]);
          expect(refused.exitCode).toBe(1);
          expect(decodeEnvelope(refused.stdout).plan).toMatchObject({
            refused: true,
            findings: [
              {
                code: "profile-bundle-incomplete",
                message: expect.stringContaining("imports left-pad"),
              },
            ],
          });

          const file = path.join(beside, "ci.tar.gz");
          expectSuccess(yield* hostTack(world, ["bundle", "export", "tools:ci", file, "--apply"]));
          // The bundle travels to a machine that does not know its source.
          expectSuccess(yield* hostTack(world, ["source", "remove", "tools", "--apply"]));
          expectSuccess(yield* hostTack(world, ["adapter", "enable", "claude", "--apply"]));
          yield* applyBundle(world, file);

          const ran = yield* spawnTack(world, ["script", "run", "report"]);
          const { outcome, core } = decodeRun(expectSuccess(ran).result);
          expect(outcome).toMatchObject({ code: "success" });
          expect(core).toMatchObject({ primary: { encoded: { from: "bundle" } } });
        }),
      ),
    60_000,
  );
});
