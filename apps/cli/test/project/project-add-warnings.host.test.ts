import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { expectSuccess } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { addShadowingSources, hostTack, withTackWorld } from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("the setup warnings of project add", (projectIt) => {
  projectIt.effect("reports what the project's first sync would warn about, and succeeds", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        yield* addShadowingSources(fixture);
        const envelope = expectSuccess(yield* hostTack(fixture, ["project", "add", "workspace"]));
        expect(
          envelope.diagnostics
            .filter(({ severity }) => severity === "warning")
            .map(({ code }) => code),
        ).toEqual(["projects-unmatched", "resource-shadowed", "resource-shadowed"]);
      }),
    ),
  );
});
