import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { runHost } from "#test/support/host-runner.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { LiveTestLayer } from "#test/support/live-test-layer.ts";
import { profileFixture } from "#test/support/profile-fixture.ts";
import { seedSource, profileSourceFiles } from "#test/support/source-tree.ts";
import { exitCodeForEnvelope } from "../../src/cli/envelope/public-outcome.ts";
import { registerSource } from "../../src/features/sources/source.ts";
import { runProfileApply } from "../../src/features/profiles/profile-apply.ts";
import { readState } from "../../src/services/state-store.ts";
import { ProfileListPayloadSchema } from "../../src/features/profiles/profile-list.ts";

const fixture = Effect.gen(function* () {
  const f = yield* profileFixture;
  const list = (...args: ReadonlyArray<string>) =>
    f
      .run(
        runHost({
          args: ["profile", ...args],
          env: { HOME: f.home, TACK_STATE_DIR: f.path.join(f.home, "state") },
        }),
      )
      .pipe(Effect.map((result) => result.stdout));
  return { ...f, list };
});

it.layer(LiveTestLayer)("profile list", (test) => {
  test.effect(
    "lists each declared profile by the reference apply takes and where it is applied, without writing state",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        yield* f.write(
          "source/tack.yaml",
          "version: 1\nname: tools\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}, {name: lint, path: lint.yaml}]\n",
        );
        yield* f.write(
          "source/lint.yaml",
          "version: 1\nname: lint\nmembers: [tools:skill:notes]\n",
        );
        yield* f.run(runProfileApply(f.options, f.request));
        const before = yield* readState(f.options);
        const envelope = decodeEnvelope(yield* f.list("--json"));
        expect(exitCodeForEnvelope(envelope)).toBe(0);
        expect(envelope.result).toEqual({
          kind: "profile-list",
          profiles: [
            {
              reference: "tools:ci",
              name: "ci",
              path: "ci.yaml",
              source: { label: "tools", path: f.source, registrationId: f.sourceId },
              appliedTo: [{ _tag: "project", projectName: "ci" }],
              enabledFor: [],
            },
            {
              reference: "tools:lint",
              name: "lint",
              path: "lint.yaml",
              source: { label: "tools", path: f.source, registrationId: f.sourceId },
              appliedTo: [],
              enabledFor: [],
            },
          ],
          findings: [],
        });
        expect(decodeEnvelope(yield* f.list("list", "--json")).result).toEqual(envelope.result);
        expect(yield* readState(f.options)).toEqual(before);
        const text = yield* f.list();
        expect(text).toContain("tools:ci");
        expect(text).toContain("applied to ci");
        expect(text).toContain("tack profile check tools:ci");
      }),
  );

  test.effect(
    "lists the sources of a label they share by path only, without a reference, and skips a source it cannot read",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const twin = f.path.join(f.root, "twin");
        const gone = f.path.join(f.root, "gone");
        // The twin declares tools, the label of the fixture's source, so neither has it.
        yield* seedSource(twin, profileSourceFiles());
        yield* seedSource(gone, profileSourceFiles());
        const twinId = (yield* registerSource(f.options, { sourcePath: twin })).registration.id;
        yield* registerSource(f.options, { sourcePath: gone });
        yield* f.fs.remove(gone, { recursive: true });
        const { profiles } = Schema.decodeUnknownSync(ProfileListPayloadSchema)(
          decodeEnvelope(yield* f.list("--json")).result,
        );
        expect(profiles.map(({ reference, source }) => [reference, source])).toEqual(
          expect.arrayContaining([
            [undefined, { path: twin, registrationId: twinId }],
            [undefined, { path: f.source, registrationId: f.sourceId }],
          ]),
        );
        expect(profiles).toHaveLength(2);
      }),
  );

  test.effect("reports a broken declaration as a finding beside the valid ones", () =>
    Effect.gen(function* () {
      const f = yield* fixture;
      yield* f.write(
        "source/tack.yaml",
        "version: 1\nname: tools\nskills: [{path: skills}]\nprofiles: [{name: ci, path: ci.yaml}, {name: ci, path: other.yaml}, {path: lost.yaml}]\n",
      );
      const envelope = decodeEnvelope(yield* f.list("--json"));
      expect(envelope).toMatchObject({ classification: "partial" });
      expect(envelope.result).toMatchObject({
        profiles: [],
        findings: [
          { code: "profile-declaration-invalid", field: "profiles[2]" },
          { code: "profile-declaration-duplicate" },
          { code: "profile-declaration-duplicate" },
        ],
      });
      // The envelope sorts its warnings and keeps one per code and location.
      expect(envelope.diagnostics.map(({ code }) => code)).toEqual([
        "profile-declaration-duplicate",
        "profile-declaration-invalid",
      ]);
    }),
  );
});
