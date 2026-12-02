import { fakeGit } from "#test/support/fake-git.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { runHost } from "#test/support/host-runner.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { encodeStateFixture } from "#test/support/state-fixture.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { Installation } from "../../services/installation.ts";

/** `tack upgrade` from a Bun install whose state turns `enabled` on. */
const upgradeOn = (enabled: ReadonlyArray<"docs" | "scripts">) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-upgrade-" });
    yield* fileSystem.writeFileString(
      path.join(root, "state.json"),
      encodeStateFixture({ version: 1, data: { enabledExtensions: enabled } }),
    );
    const { stdout } = yield* runHost({
      args: ["--json", "--state-dir", root, "upgrade"],
      git: fakeGit(root, []),
    }).pipe(
      Effect.provideService(Installation, {
        kind: "bun",
        payloadPackage: () => Effect.succeed({ _tag: "missing" }),
        crashPoint: () => Effect.void,
      }),
    );
    return decodeEnvelope(stdout).result;
  });

it.layer(LiveTestLayer)("tack upgrade", (test) => {
  test.effect("names the payload package of each enabled extension that has one", () =>
    Effect.gen(function* () {
      expect(yield* upgradeOn(["docs", "scripts"])).toMatchObject({
        command: ["bun", "add", "--global", "@tackup/cli@latest", "@tackup/docs@latest"],
      });
      expect(yield* upgradeOn(["scripts"])).toMatchObject({
        command: ["bun", "add", "--global", "@tackup/cli@latest"],
      });
    }),
  );
});
