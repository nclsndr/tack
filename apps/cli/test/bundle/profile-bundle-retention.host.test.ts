import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { runBundleApply } from "../../src/features/profiles/bundle-apply.ts";
import { readState } from "../../src/services/state-store.ts";
import { bundleFixture } from "#test/support/bundle-fixture.ts";
import { faultyFileSystem, platformTestError } from "#test/support/faults.ts";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { mkdirSync, writeFileSync } from "node:fs";

it.layer(LiveTestLayer)("bundle payload retention", (test) => {
  test.effect("a linked payload parent in the state directory refuses the apply", () =>
    Effect.gen(function* () {
      const { fs, path, root, options, request, run, file } = yield* bundleFixture;
      const elsewhere = path.join(root, "elsewhere");
      yield* fs.makeDirectory(elsewhere);
      const bundles = path.join(options.stateDirectory, "bundles");
      yield* fs.symlink(elsewhere, bundles);
      const before = yield* readState(options);
      const result = yield* run(runBundleApply(options, { ...request, file, force: true }));
      expect(result.plan.refused).toBe(true);
      expect(result.plan.findings[0]).toMatchObject({
        code: "profile-bundle-identity",
        message: expect.stringContaining(`Unsafe retained payload parent ${bundles}.`),
      });
      expect(yield* readState(options)).toEqual(before);
      expect(yield* fs.readDirectory(elsewhere)).toEqual([]);
    }),
  );

  test.effect("a folder that appears at the payload path during the apply is not Tack's", () =>
    Effect.gen(function* () {
      const { fs, path, options, request, run, file, archive } = yield* bundleFixture;
      const payload = path.join(options.stateDirectory, "bundles", archive.manifest.identity);
      const before = yield* readState(options);
      const apply = run(runBundleApply(options, { ...request, file }));
      const result = yield* provideTestFileSystem(
        apply,
        yield* faultyFileSystem({
          makeDirectory: (folder) => {
            if (folder !== payload) return undefined;
            mkdirSync(payload);
            writeFileSync(path.join(payload, "theirs.txt"), "theirs");
            return undefined;
          },
        }),
      );
      expect(result.plan.findings).toMatchObject([
        { code: "profile-bundle-file-access-failed", message: expect.stringContaining(payload) },
      ]);
      // No registration names it, so the next apply refuses it too.
      expect(yield* readState(options)).toEqual(before);
      expect((yield* apply).plan.findings).toMatchObject([{ code: "profile-bundle-identity" }]);
      expect(yield* fs.readDirectory(payload)).toEqual(["theirs.txt"]);
    }),
  );

  test.effect("a payload folder Tack could not register goes, so the apply runs again", () =>
    Effect.gen(function* () {
      const { fs, path, options, request, run, file, archive } = yield* bundleFixture;
      const payload = path.join(options.stateDirectory, "bundles", archive.manifest.identity);
      const statePath = path.join(options.stateDirectory, "state.json");
      const apply = run(runBundleApply(options, { ...request, file }));
      const stopped = yield* provideTestFileSystem(
        Effect.flip(apply),
        yield* faultyFileSystem({
          rename: (_from, to) => (to === statePath ? platformTestError("rename") : undefined),
        }),
      );
      expect(stopped).toMatchObject({ _tag: "StateStorageError" });
      expect(yield* fs.exists(payload)).toBe(false);
      expect((yield* apply).plan.refused).toBe(false);
      expect(yield* fs.exists(path.join(payload, "manifest.json"))).toBe(true);
    }),
  );

  test.effect("an extra entry in a retained payload refuses its reuse", () =>
    Effect.gen(function* () {
      const { fs, path, options, request, run, file, archive } = yield* bundleFixture;
      expect((yield* run(runBundleApply(options, { ...request, file }))).plan.refused).toBe(false);
      const payload = path.join(options.stateDirectory, "bundles", archive.manifest.identity);
      yield* fs.writeFileString(path.join(payload, "extra"), "foreign");
      const applied = yield* readState(options);
      const reused = yield* run(runBundleApply(options, { ...request, file, force: true }));
      expect(reused.plan.findings[0]).toMatchObject({
        code: "profile-bundle-identity",
        message: `Foreign/changed retained payload inventory at ${payload}. Repair it before reuse.`,
      });
      expect(yield* readState(options)).toEqual(applied);
    }),
  );
});
