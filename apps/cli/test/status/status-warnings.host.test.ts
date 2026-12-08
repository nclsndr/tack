import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { addShadowingSources, hostTack, withTackWorld } from "#test/support/tack-world.ts";

/** The setup warnings of `status --project workspace`, which must still succeed. */
const statusWarnings = (fixture: Parameters<typeof hostTack>[0]) =>
  hostTack(fixture, ["status", "--project", "workspace"]).pipe(
    Effect.map((run) =>
      expectSuccess(run).diagnostics.filter(({ severity }) => severity === "warning"),
    ),
  );

it.layer(LiveTestLayer)("the setup warnings of status", (statusIt) => {
  statusIt.effect(
    "names shadowed resources, unmatched projects and links Git does not ignore",
    () =>
      withTackWorld((fixture) =>
        Effect.gen(function* () {
          yield* addShadowingSources(fixture);
          expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
          const warnings = yield* statusWarnings(fixture);
          expect(warnings.map(({ code }) => code)).toEqual([
            "link-not-ignored",
            "projects-unmatched",
            "resource-shadowed",
            "resource-shadowed",
          ]);
          expect(warnings[0]).toMatchObject({
            details: {
              subject: {
                projectName: "workspace",
                lines: expect.arrayContaining([
                  "/.agents/skills/review",
                  "/.claude/agents/reviewer.md",
                ]),
              },
            },
          });
        }),
      ),
  );

  statusIt.effect("warns nothing once .gitignore holds the lines the warning printed", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        expectSuccess(yield* hostTack(fixture, ["adapter", "enable", "claude", "--apply"]));
        expectSuccess(yield* hostTack(fixture, ["sync", "--all", "--apply"]));
        const [unignored] = yield* statusWarnings(fixture);
        const { lines } = Schema.decodeUnknownSync(
          Schema.Struct({ subject: Schema.Struct({ lines: Schema.Array(Schema.String) }) }),
        )(unignored?.details).subject;
        yield* fileSystem.writeFileString(
          path.join(fixture.primaryRoot, ".gitignore"),
          `${lines.join("\n")}\n`,
        );
        expect(yield* statusWarnings(fixture)).toEqual([]);
      }),
    ),
  );
});
