import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { runBundleApply } from "../../src/features/profiles/bundle-apply.ts";
import {
  checkProfileInContext,
  profileContext,
} from "../../src/features/profiles/profile-check.ts";
import { runProfileSaveSelection } from "../../src/features/profiles/profile-copy.ts";
import { saveProfile } from "../../src/features/profiles/profile-save.ts";
import { readState } from "../../src/services/state-store.ts";
import { bundleFixture } from "#test/support/bundle-fixture.ts";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { decodeEnvelope } from "#test/support/envelope.ts";
import { profileFixture } from "#test/support/profile-fixture.ts";
import { declare, seedSource } from "#test/support/source-tree.ts";
import { hostTack, humanTack, withTackWorld } from "#test/support/tack-world.ts";

it.layer(LiveTestLayer)("profile save guards", (test) => {
  test.effect("a lock record that names no live owner still refuses the save as busy", () =>
    Effect.gen(function* () {
      const { fs, path, source, options } = yield* profileFixture;
      const lock = path.join(source, ".tack-profile-save.lock");
      const before = yield* fs.readFileString(path.join(source, "tack.yaml"));
      for (const record of ["not a lock record\n", `${"9".repeat(20)}:abc\n`]) {
        yield* fs.writeFileString(lock, record);
        const result = yield* saveProfile(options, {
          sourcePath: source,
          profile: { version: 1, name: "fresh", members: [] },
        });
        expect(result.saved).toBe(false);
        expect(result.report.findings).toContainEqual(
          expect.objectContaining({
            code: "profile-save-conflict",
            message: "The source is locked by another save. Reload and retry after it finishes.",
          }),
        );
      }
      expect(yield* fs.exists(path.join(source, "profiles/fresh.yaml"))).toBe(false);
      expect(yield* fs.readFileString(path.join(source, "tack.yaml"))).toBe(before);
    }),
  );

  test.effect("a declaration that stops parsing during the save is refused as changed", () =>
    Effect.gen(function* () {
      const { fs, path, source, options } = yield* profileFixture;
      const live = yield* FileSystem.FileSystem;
      const declaration = path.join(source, "tack.yaml");
      const lock = path.join(source, ".tack-profile-save.lock");
      const before = yield* fs.readFileString(declaration);
      // Once the save holds its lock, the declaration it reads again no longer parses.
      const edited: FileSystem.FileSystem = {
        ...live,
        readFileString: (file, encoding) =>
          file === declaration
            ? Effect.flatMap(live.exists(lock), (locked) =>
                locked === true
                  ? Effect.succeed("version: [\n")
                  : live.readFileString(file, encoding),
              )
            : live.readFileString(file, encoding),
      };
      const result = yield* provideTestFileSystem(
        saveProfile(options, {
          sourcePath: source,
          profile: { version: 1, name: "fresh", members: [] },
        }),
        edited,
      );
      expect(result.saved).toBe(false);
      expect(result.report.findings).toContainEqual(
        expect.objectContaining({
          code: "profile-save-conflict",
          message: "The source declaration changed after validation.",
        }),
      );
      expect(yield* fs.exists(path.join(source, "profiles/fresh.yaml"))).toBe(false);
      expect(yield* fs.readFileString(declaration)).toBe(before);
    }),
  );
  test.effect("a profile the source does not declare checks as invalid and unlinked", () =>
    Effect.gen(function* () {
      const { source, options } = yield* profileFixture;
      const context = yield* profileContext(options, source);
      const report = yield* checkProfileInContext(context, "missing");
      expect(report).toMatchObject({
        profileName: "missing",
        structural: "invalid",
        linkage: "unchecked",
        direct: [],
        required: [],
      });
      expect(report.findings).toContainEqual(
        expect.objectContaining({
          code: "profile-undeclared",
          message: "Profile missing is not declared by this source.",
        }),
      );
    }),
  );

  test.effect("saving a selection into a bundle projection is refused before any write", () =>
    Effect.gen(function* () {
      const { fs, path, options, request, run, file } = yield* bundleFixture;
      yield* run(runBundleApply(options, { ...request, file }));
      const projection = (yield* readState(options)).data.sources.find(
        (registration) => registration.bundle !== undefined,
      );
      if (projection === undefined) throw new Error("The bundle was not applied.");
      const result = yield* runProfileSaveSelection(options, {
        input: { user: true },
        source: projection.canonicalPath,
        name: "copy",
        edit: false,
        apply: true,
      });
      expect(result.saved).toBe(false);
      expect(result.plan.findings).toContainEqual(
        expect.objectContaining({ code: "profile-bundle-immutable" }),
      );
      expect(yield* fs.exists(path.join(projection.canonicalPath, "profiles/copy.yaml"))).toBe(
        false,
      );
    }),
  );

  test.effect("names the severity of what the source and the save itself find", () =>
    withTackWorld((fixture) =>
      Effect.gen(function* () {
        const twin = "{name: twin, path: twin.yaml}";
        yield* seedSource(fixture.sourceDirectory, {
          "tack.yaml": declare(
            "source",
            "skills: [{path: skills}]",
            `profiles: [{name: ci, path: ci.yaml}, ${twin}, ${twin}]`,
          ),
          "ci.yaml": "version: 1\nname: ci\nmembers: []\n",
        });
        const save = ["profile", "save", "source", "ci", "--input", "user"];
        const { plan } = decodeEnvelope((yield* hostTack(fixture, save)).stdout);
        const duplicate = { code: "profile-declaration-duplicate", severity: "error" };
        expect(plan).toMatchObject({
          findings: [
            duplicate,
            duplicate,
            { code: "profile-copy-edit-required", severity: "error" },
          ],
        });
        const text = yield* humanTack(fixture, save);
        expect(text).toContain("\nerror profile-declaration-duplicate\n");
        expect(text).toContain("\nerror profile-copy-edit-required\n");
      }),
    ),
  );

  test.effect("an explicit edit of a declared profile replaces its members in place", () =>
    Effect.gen(function* () {
      const { fs, path, source, options } = yield* profileFixture;
      const request = { input: { user: true }, source: source, name: "ci", apply: true };
      const refused = yield* runProfileSaveSelection(options, { ...request, edit: false });
      expect(refused.saved).toBe(false);
      expect(refused.plan.findings.map((finding) => finding.code)).toEqual([
        "profile-copy-edit-required",
      ]);
      const edited = yield* runProfileSaveSelection(options, { ...request, edit: true });
      expect(edited.saved).toBe(true);
      expect(edited.plan.removed.map((address) => address.name)).toEqual(["review"]);
      expect(Bun.YAML.parse(yield* fs.readFileString(path.join(source, "ci.yaml")))).toMatchObject({
        name: "ci",
        members: [],
      });
    }),
  );
});
