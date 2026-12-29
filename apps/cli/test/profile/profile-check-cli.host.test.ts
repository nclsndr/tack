import { fakeGit } from "#test/support/fake-git.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { exitCodeForEnvelope } from "../../src/cli/envelope/public-outcome.ts";
import { runHost } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { declare, profileSourceFiles, seedSource } from "#test/support/source-tree.ts";

it.layer(LiveTestLayer)("profile files through profile check", (test) => {
  test.effect(
    "prints file locations, error exit status and the same in-process inventory without any state write",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "profile-cli-" }),
        );
        yield* fs.writeFileString(
          path.join(root, "tack.yaml"),
          "version: 1\nname: tools\nagents:\n  - path: run.md\nprofiles:\n  - name: ci\n    path: ci.yaml\n",
        );
        yield* fs.writeFileString(
          path.join(root, "run.md"),
          "---\nname: run\ndescription: Run\n---\nRun",
        );
        yield* fs.writeFileString(
          path.join(root, "ci.yaml"),
          "version: 1\nname: ci\nmembers: [tools:agent:run]\n",
        );
        const state = path.join(root, "state");
        const run = (args: ReadonlyArray<string>) =>
          runHost({
            args: ["--state-dir", state, ...args],
            git: fakeGit(root, []),
          }).pipe(Effect.map((result) => result.stdout));
        const command = ["profile", "check", path.join(root, "ci.yaml")];
        const text = yield* run(command);
        expect(text).toContain("Structure: valid · Source linkage: complete");
        expect(text).toContain("Direct members (1)");
        const valid = decodeEnvelope(yield* run(["--json", ...command]));
        expect(exitCodeForEnvelope(valid)).toBe(0);
        expect(valid.result).toMatchObject({ kind: "check-report", summary: { errors: 0 } });
        yield* fs.writeFileString(
          path.join(root, "ci.yaml"),
          "version: 1\nname: ci\nmembers: [tools:skill:missing]\n",
        );
        const invalidText = yield* run(command);
        expect(invalidText).toContain(
          `${path.join(root, "ci.yaml")}:3\n  Member tools:skill:missing is missing in its owning source.\n  error profile-member-missing\n`,
        );
        const invalid = decodeEnvelope(yield* run(["--json", ...command]));
        expect(exitCodeForEnvelope(invalid)).toBe(1);
        expect(invalid.result).toMatchObject({
          findings: [expect.objectContaining({ code: "profile-member-missing" })],
        });
        expect(yield* fs.exists(state)).toBe(false);
      }),
  );

  test.effect.each([
    { profiles: "[{name: ci, path: ci.yaml}, {name: ci, path: other.yaml}]", checked: [] },
    {
      profiles:
        "[{name: ci, path: ci.yaml}, {name: ci, path: other.yaml}, {name: solo, path: solo.yaml}]",
      checked: ["solo.yaml"],
    },
  ])("fails once on two profiles of one name in $profiles", ({ profiles, checked }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "profile-cli-" }),
      );
      yield* seedSource(
        root,
        profileSourceFiles({
          "tack.yaml": declare("tools", "skills: [{path: skills}]", `profiles: ${profiles}`),
          "other.yaml": "version: 1\nname: ci\nmembers: []\n",
          "solo.yaml": "version: 1\nname: solo\nmembers: [tools:skill:review]\n",
        }),
      );
      const { stdout } = yield* runHost({
        args: ["--state-dir", path.join(root, "state"), "--json", "profile", "check", root],
        git: fakeGit(root, []),
      });
      const envelope = decodeEnvelope(stdout);
      expect(exitCodeForEnvelope(envelope)).toBe(1);
      expect(envelope.result).toMatchObject({
        checks:
          checked.length === 0
            ? [{ kind: "source", path: root, details: [] }]
            : checked.map((file) => ({ kind: "profile", path: path.join(root, file) })),
        findings: [
          {
            code: "profile-declaration-duplicate",
            severity: "error",
            file: path.join(root, "tack.yaml"),
            line: 4,
          },
        ],
      });
    }),
  );
});
