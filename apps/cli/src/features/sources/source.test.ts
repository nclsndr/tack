import { skillText } from "#test/support/source-tree.ts";
import { withStateFixture } from "#test/support/state-fixture.ts";
import { inspectSourcesAt, resolveCatalogAt } from "#test/support/snapshot-helpers.ts";

import { catalogReport } from "../../domain/sources/catalog-report.ts";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { faultyFileSystem, platformTestError } from "#test/support/faults.ts";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, PlatformError, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import {
  makeSourceService,
  registerSource,
  relocateSource,
  resolveSourceLabels,
  Source,
  SourcePathConflictError,
  SourceRegistrationNotFoundError,
  SourceStorageError,
  SourceValidationError,
} from "./source.ts";
import { readState, StateStore } from "../../services/state-store.ts";
import { bundleSourceLabel } from "../../domain/bundles/bundle-registration.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";

const declarationFileName = "tack.yaml";
const stateFileName = "state.json";

const validDeclaration = (name: string) => `version: 1\nname: ${name}\nskills:\n  - path: skills\n`;

type SourceRequirements =
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | Source
  | StateStore;

const withSecureRandom = <A, E>(
  effect: Effect.Effect<A, E, SourceRequirements>,
  random: SecureRandom.SecureRandom["Service"],
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* effect.pipe(
      Effect.provideService(Source, makeSourceService(random, fileSystem, path)),
      Effect.provideService(SecureRandom.SecureRandom, random),
    );
  });

const platformNotFoundError = (method: string, targetPath: string) =>
  PlatformError.systemError({
    _tag: "NotFound",
    method,
    module: "source-test",
    pathOrDescriptor: targetPath,
  });

const createSource = Effect.fnUntraced(function* (
  parent: string,
  name: string,
  declaration = validDeclaration(name),
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sourcePath = path.join(parent, name);
  yield* fileSystem.makeDirectory(sourcePath, { recursive: true });
  yield* fileSystem.writeFileString(path.join(sourcePath, declarationFileName), declaration);

  return sourcePath;
});

it.layer(LiveTestLayer)("source registration", (sourceIt) => {
  sourceIt.effect(
    "gives each source its declared label, and none to any source that shares it, built-in ones included",
    () =>
      withStateFixture(({ options, root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const random = yield* SecureRandom.SecureRandom;
          const builtinPath = yield* createSource(root, "builtin", "version: 1\nname: tack\n");
          const builtin = {
            canonicalPath: yield* fs.realPath(builtinPath),
            id: "00000000-0000-4000-8000-000000000010",
          };
          const sources = [
            yield* createSource(
              root,
              "first",
              "version: 1\nname: personal-brain\nmaintainers: [platform team, ada]\n",
            ),
            yield* createSource(root, "second", "version: 1\nname: personal-brain\n"),
            yield* createSource(root, "local-notes"),
            yield* createSource(
              root,
              "named-tack",
              "version: 1\nname: tack\nskills:\n  - path: skills\n",
            ),
            // No built-in source of that name is present, so its name is free.
            yield* createSource(root, "scripts", "version: 1\nname: tack-scripts\n"),
          ];
          for (const sourcePath of sources) yield* registerSource(options, { sourcePath });
          const skill = path.join(root, "named-tack", "skills", "kept");
          yield* fs.makeDirectory(skill, { recursive: true });
          yield* fs.writeFileString(
            path.join(skill, "SKILL.md"),
            skillText("kept", {
              description: "A skill of a source that shares its label",
              body: "",
            }),
          );
          const withBuiltin = Effect.provideService(
            Source,
            makeSourceService(random, fs, path, [builtin]),
          );
          const inspections = yield* inspectSourcesAt(options).pipe(withBuiltin);
          const byPath = (name: string) =>
            inspections.find((source) => path.basename(source.registration.canonicalPath) === name);
          const registered = (name: string) =>
            `the source at ${byPath(name)?.registration.canonicalPath} (registration ${byPath(name)?.registration.id})`;
          // Neither source of a shared label keeps it, whatever their order in the state, and each
          // has the same issue, which names them both, in the state's order, and the fix.
          const [earlier = "", later = ""] = ["first", "second"].toSorted((left, right) =>
            (byPath(left)?.registration.id ?? "").localeCompare(
              byPath(right)?.registration.id ?? "",
            ),
          );
          const shared = `The label personal-brain is declared by ${registered(earlier)} and ${registered(later)}, and a label names one source alone, so none of them has it while they share it. Rename \`name\` in the tack.yaml of one of them, or remove one of them with \`tack source remove <registration ID>\`.`;
          for (const name of ["first", "second"]) {
            expect(byPath(name)).not.toHaveProperty("label");
            expect(byPath(name)).toMatchObject({
              status: "healthy",
              labelOrigin: "clashing",
              labelIssues: [{ code: "source-label-clash", message: shared }],
            });
          }
          expect(byPath("first")).toMatchObject({ maintainers: ["platform team", "ada"] });
          expect(byPath("local-notes")).toMatchObject({
            status: "healthy",
            label: "local-notes",
            labelOrigin: "declared",
          });
          expect(byPath("local-notes")).not.toHaveProperty("labelIssues");
          // A built-in source holds its label as any other: one that shares it loses it too.
          for (const name of ["builtin", "named-tack"]) {
            expect(byPath(name)).not.toHaveProperty("label");
            expect(byPath(name)).toMatchObject({
              status: "healthy",
              labelOrigin: "clashing",
              labelIssues: [
                {
                  code: "source-label-clash",
                  // The fix names only the source that can change: never the built-in one.
                  message: `The label tack is declared by the built-in source at ${byPath("builtin")?.registration.canonicalPath} and ${registered("named-tack")}, and a label names one source alone, so none of them has it while they share it. A built-in source cannot change its name: rename \`name\` in the tack.yaml of ${registered("named-tack")}, or remove each registered one with \`tack source remove <registration ID>\`.`,
                },
              ],
            });
          }
          expect(byPath("scripts")).toMatchObject({
            label: "tack-scripts",
            labelOrigin: "declared",
          });
          expect(inspections.filter((source) => source.status === "unhealthy")).toEqual([]);
          const catalog = yield* resolveCatalogAt(options).pipe(withBuiltin);
          // A source without a label keeps its resources.
          expect(catalog.entries.some((entry) => entry.address.name === "kept")).toBe(true);
          expect(
            catalogReport(catalog).issues.filter((issue) => issue.code === "source-label-clash"),
          ).toHaveLength(4);
        }),
      ),
  );

  sourceIt.effect("rejects missing and ID-shaped names and empty maintainer entries", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        for (const [name, declaration, key] of [
          ["id-name", "version: 1\nname: 0edf1f6f-c71b-40c6-bf98-fde02235a02f\n", "name"],
          ["empty-maintainer", 'version: 1\nname: x\nmaintainers: ["", x]\n', "maintainers"],
          ["unnamed", "version: 1\nskills: []\n", 'Add "name: unnamed" to it'],
          ["My Notes", "version: 1\nskills: []\n", 'Add "name: my-notes" to it'],
          ["___", "version: 1\nskills: []\n", "Add a name: line"],
        ] as const) {
          const sourcePath = yield* createSource(root, name, declaration);
          const error = yield* Effect.flip(registerSource(options, { sourcePath }));
          expect(error).toBeInstanceOf(SourceValidationError);
          expect(error.message).toContain(key);
        }
      }),
    ),
  );

  sourceIt.effect("exposes plain issue data for validation, storage, and location failures", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const requestedPath = yield* createSource(root, "source");
        const registered = yield* registerSource(options, { sourcePath: requestedPath });
        const sourcePath = registered.registration.canonicalPath;
        const service = yield* Source;
        const failures = [
          {
            observation: Effect.fail(
              new SourceValidationError({
                code: "declaration-version-unsupported",
                message: "Unsupported version.",
                sourcePath,
              }),
            ),
            expected: {
              code: "declaration-version-unsupported",
              message: "Unsupported version.",
              sourcePath,
            },
          },
          {
            observation: Effect.fail(
              new SourceStorageError({
                code: "source-access-failed",
                message: "Read refused.",
                operation: "resolve source path",
                path: sourcePath,
              }),
            ),
            expected: {
              code: "source-access-failed",
              message: "Read refused.",
              operation: "resolve source path",
              path: sourcePath,
            },
          },
          {
            observation: Effect.succeed({
              canonicalPath: `${sourcePath}/moved`,
              declaration: { version: 1 as const, name: "source" },
            }),
            expected: {
              code: "source-location-changed",
              message: "The registered path now resolves to a different canonical location.",
              sourcePath,
            },
          },
        ];
        for (const { observation, expected } of failures) {
          const inspected = yield* inspectSourcesAt(options).pipe(
            Effect.provideService(Source, { ...service, validate: () => observation }),
          );
          expect(Schema.decodeUnknownSync(Schema.Json)(inspected)).toEqual(inspected);
          expect(inspected).toEqual([
            { registration: expect.any(Object), status: "unhealthy", issue: expected },
          ]);
          expect(
            Object.getPrototypeOf(
              inspected[0]?.status === "unhealthy" ? inspected[0].issue : undefined,
            ),
          ).toBe(Object.prototype);
        }
      }),
    ),
  );
  sourceIt.effect("lists the docs resources a registered source declares", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sourcePath = yield* createSource(root, "source");
        yield* fileSystem.makeDirectory(path.join(sourcePath, "knowledge"));
        yield* fileSystem.writeFileString(
          path.join(sourcePath, declarationFileName),
          "version: 1\nname: source\ndocs:\n  - name: handbook\n    path: knowledge\n  - name: notes\n    owner: private\n    path: knowledge\n  - name: broken\n    path: missing\n",
        );
        const expected = [{ name: "handbook" }];
        expect((yield* registerSource(options, { sourcePath })).docs).toEqual(expected);
        expect(yield* registerSource(options, { sourcePath })).toMatchObject({
          alreadyRegistered: true,
          docs: expected,
        });
        const plain = yield* createSource(root, "plain");
        expect((yield* registerSource(options, { sourcePath: plain })).docs).toEqual([]);
      }),
    ),
  );
  sourceIt.effect("collapses canonical aliases and keeps one stable registration identity", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sourcePath = yield* createSource(root, "source");
        const aliasPath = path.join(root, "source-alias");
        yield* fileSystem.symlink(sourcePath, aliasPath);

        const first = yield* registerSource(options, { sourcePath });
        const repeated = yield* registerSource(options, { sourcePath });
        const aliased = yield* registerSource(options, { sourcePath: aliasPath });
        const unchangedRelocation = yield* relocateSource(options, {
          registrationId: first.registration.id,
          sourcePath,
        });
        const state = yield* readState(options);

        expect(first.alreadyRegistered).toBe(false);
        expect(repeated.alreadyRegistered).toBe(true);
        expect(aliased.alreadyRegistered).toBe(true);
        expect(repeated.registration.id).toBe(first.registration.id);
        expect(aliased.registration.id).toBe(first.registration.id);
        expect(first.registration.canonicalPath).toBe(yield* fileSystem.realPath(sourcePath));
        expect(unchangedRelocation.relocated).toBe(false);
        expect(state.data.sources).toEqual([first.registration]);
      }),
    ),
  );

  sourceIt.effect("relocates explicitly while preserving identity", () =>
    withStateFixture(({ options, root, stateDirectory }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sourcePath = yield* createSource(root, "source-before-move");
        const movedPath = path.join(root, "source-after-move");
        const registered = yield* registerSource(options, { sourcePath });
        yield* fileSystem.rename(sourcePath, movedPath);
        const statePath = path.join(stateDirectory, stateFileName);
        const stateBeforeInspection = yield* fileSystem.readFileString(statePath);

        const beforeRelocation = yield* inspectSourcesAt(options);

        expect(beforeRelocation).toMatchObject([
          {
            issue: { code: "source-missing" },
            registration: { id: registered.registration.id },
            status: "unhealthy",
          },
        ]);
        expect(yield* fileSystem.readFileString(statePath)).toBe(stateBeforeInspection);

        const relocated = yield* relocateSource(options, {
          registrationId: registered.registration.id,
          sourcePath: movedPath,
        });
        const afterRelocation = yield* inspectSourcesAt(options);

        expect(relocated.relocated).toBe(true);
        expect(relocated.registration.id).toBe(registered.registration.id);
        expect(relocated.registration.canonicalPath).toBe(yield* fileSystem.realPath(movedPath));
        expect(afterRelocation).toMatchObject([
          { registration: relocated.registration, status: "healthy" },
        ]);
      }),
    ),
  );

  sourceIt.effect("retains a deleted source and reports it unhealthy without writing state", () =>
    withStateFixture(({ options, root, stateDirectory }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sourcePath = yield* createSource(root, "source");
        const registered = yield* registerSource(options, { sourcePath });
        yield* fileSystem.remove(sourcePath, { recursive: true });
        const statePath = path.join(stateDirectory, stateFileName);
        const stateBeforeInspection = yield* fileSystem.readFileString(statePath);

        const inspection = yield* inspectSourcesAt(options);
        const state = yield* readState(options);

        expect(inspection).toMatchObject([
          {
            issue: { code: "source-missing" },
            registration: { id: registered.registration.id },
            status: "unhealthy",
          },
        ]);
        expect(state.data.sources).toEqual([registered.registration]);
        expect(yield* fileSystem.readFileString(statePath)).toBe(stateBeforeInspection);
      }),
    ),
  );

  sourceIt.effect("reports a canonical target change as unhealthy without following it", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sourcePath = yield* createSource(root, "source-before-move");
        const movedPath = path.join(root, "source-after-move");
        const registered = yield* registerSource(options, { sourcePath });
        yield* fileSystem.rename(sourcePath, movedPath);
        yield* fileSystem.symlink(movedPath, sourcePath);

        const inspection = yield* inspectSourcesAt(options);

        expect(inspection).toMatchObject([
          {
            issue: { code: "source-location-changed" },
            registration: { id: registered.registration.id },
            status: "unhealthy",
          },
        ]);
      }),
    ),
  );

  sourceIt.effect("classifies every rejected path and declaration without changing state", () =>
    withStateFixture(({ options, root, stateDirectory }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const statePath = path.join(stateDirectory, stateFileName);
        const invalidCases = [
          { code: "source-missing", declaration: undefined, kind: "missing" },
          { code: "source-not-directory", declaration: undefined, kind: "file" },
          { code: "declaration-missing", declaration: undefined, kind: "directory" },
          { code: "declaration-malformed", declaration: "version: [", kind: "declaration" },
          {
            code: "declaration-root-not-mapping",
            declaration: "[version, owner, kind]\n",
            kind: "declaration",
          },
          {
            code: "declaration-schema-invalid",
            declaration: "owner: invalid\nversion: 1",
            kind: "declaration",
          },
          {
            code: "declaration-schema-invalid",
            declaration: `${validDeclaration("extra")}extra: true\n`,
            kind: "declaration",
          },
          {
            code: "declaration-version-unsupported",
            declaration: "version: 99\nowner: team\nkind: skill\n",
            kind: "declaration",
          },
          {
            code: "declaration-schema-invalid",
            declaration: "version: 1\nowner: team\nkind: agent\n",
            kind: "declaration",
          },
        ] as const;
        const stateBeforeFailures = yield* fileSystem.readFileString(statePath);

        yield* Effect.forEach(invalidCases, (invalidCase, index) =>
          Effect.gen(function* () {
            const sourcePath = path.join(root, `invalid-${index}`);

            if (invalidCase.kind === "file") {
              yield* fileSystem.writeFileString(sourcePath, "not a directory");
            }
            if (invalidCase.kind === "directory") {
              yield* fileSystem.makeDirectory(sourcePath);
            }
            if (invalidCase.kind === "declaration") {
              yield* fileSystem.makeDirectory(sourcePath);
              yield* fileSystem.writeFileString(
                path.join(sourcePath, declarationFileName),
                invalidCase.declaration,
              );
            }

            const error = yield* Effect.flip(registerSource(options, { sourcePath }));

            expect(error).toBeInstanceOf(SourceValidationError);
            expect(error).toMatchObject({ code: invalidCase.code });
            expect(yield* fileSystem.readFileString(statePath)).toBe(stateBeforeFailures);
          }),
        );
      }),
    ),
  );

  sourceIt.effect("rejects relocation conflicts and unknown registration identities", () =>
    withStateFixture(({ options, root, stateDirectory }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const firstPath = yield* createSource(root, "first");
        const secondPath = yield* createSource(root, "second");
        const thirdPath = yield* createSource(root, "third");
        const first = yield* registerSource(options, { sourcePath: firstPath });
        yield* registerSource(options, { sourcePath: secondPath });
        const statePath = path.join(stateDirectory, stateFileName);
        const stateBeforeFailures = yield* fileSystem.readFileString(statePath);

        const conflict = yield* Effect.flip(
          relocateSource(options, {
            registrationId: first.registration.id,
            sourcePath: secondPath,
          }),
        );
        const notFound = yield* Effect.flip(
          relocateSource(options, {
            registrationId: "00000000-0000-4000-8000-000000000000",
            sourcePath: firstPath,
          }),
        );

        expect(conflict).toBeInstanceOf(SourcePathConflictError);
        expect(conflict).toMatchObject({ code: "source-path-already-registered" });
        expect(notFound).toBeInstanceOf(SourceRegistrationNotFoundError);
        expect(notFound).toMatchObject({ code: "registration-not-found" });
        expect(yield* fileSystem.readFileString(statePath)).toBe(stateBeforeFailures);

        const relocated = yield* relocateSource(options, {
          registrationId: first.registration.id,
          sourcePath: thirdPath,
        });

        expect(relocated.registration.canonicalPath).toBe(yield* fileSystem.realPath(thirdPath));
        expect((yield* readState(options)).data.sources).toHaveLength(2);
      }),
    ),
  );

  sourceIt.effect("maps platform failures without persisting a registration", () =>
    withStateFixture(({ options, root, stateDirectory }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const sourcePath = yield* createSource(root, "source");
        const declarationPath = path.join(sourcePath, declarationFileName);
        const statePath = path.join(stateDirectory, stateFileName);
        const stateBeforeFailures = yield* fileSystem.readFileString(statePath);
        const canonicalPath = yield* fileSystem.realPath(sourcePath);
        const realPathError = yield* provideTestFileSystem(
          Effect.flip(registerSource(options, { sourcePath })),
          yield* faultyFileSystem({
            realPath: (targetPath) =>
              targetPath === path.resolve(sourcePath) ? platformTestError("realPath") : undefined,
          }),
        );
        const statMissing = yield* provideTestFileSystem(
          Effect.flip(registerSource(options, { sourcePath })),
          yield* faultyFileSystem({
            stat: (targetPath) =>
              targetPath === canonicalPath ? platformNotFoundError("stat", targetPath) : undefined,
          }),
        );
        const statError = yield* provideTestFileSystem(
          Effect.flip(registerSource(options, { sourcePath })),
          yield* faultyFileSystem({
            stat: (targetPath) =>
              targetPath === canonicalPath ? platformTestError("stat") : undefined,
          }),
        );
        const declarationError = yield* provideTestFileSystem(
          Effect.flip(registerSource(options, { sourcePath })),
          yield* faultyFileSystem({
            readFileString: (targetPath) =>
              targetPath === declarationPath ||
              targetPath === path.join(canonicalPath, declarationFileName)
                ? platformTestError("readFileString")
                : undefined,
          }),
        );
        expect(realPathError).toBeInstanceOf(SourceStorageError);
        expect(realPathError).toMatchObject({ code: "source-access-failed" });
        expect(statMissing).toBeInstanceOf(SourceValidationError);
        expect(statMissing).toMatchObject({ code: "source-missing" });
        expect(statError).toBeInstanceOf(SourceStorageError);
        expect(statError).toMatchObject({ code: "source-access-failed" });
        expect(declarationError).toBeInstanceOf(SourceStorageError);
        expect(declarationError).toMatchObject({ code: "declaration-access-failed" });
        expect(yield* fileSystem.readFileString(statePath)).toBe(stateBeforeFailures);

        const registered = yield* registerSource(options, { sourcePath });
        // A repeated registration keeps its identity, so it never draws a new UUID.
        const repeatedWithoutUuid = yield* withSecureRandom(
          registerSource(options, { sourcePath }),
          SecureRandom.make(() => {
            throw new Error("A repeated registration generated a UUID.");
          }),
        );

        expect(repeatedWithoutUuid.registration.id).toBe(registered.registration.id);
      }),
    ),
  );

  sourceIt.effect("keeps a built-in source out of operator state and refuses relocation", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const random = yield* SecureRandom.SecureRandom;
        const canonicalPath = yield* fs.realPath(yield* createSource(root, "builtin"));
        const registration = { canonicalPath, id: "00000000-0000-4000-8000-000000000010" };
        const skillDirectory = path.join(canonicalPath, "skills", "use-tack");
        yield* fs.makeDirectory(skillDirectory, { recursive: true });
        yield* fs.writeFileString(
          path.join(skillDirectory, "SKILL.md"),
          skillText("use-tack", { description: "Built-in test skill", body: "" }),
        );
        yield* Effect.gen(function* () {
          expect(yield* registerSource(options, { sourcePath: canonicalPath })).toEqual({
            alreadyRegistered: true,
            docs: [],
            registration,
          });
          expect((yield* readState(options)).data.sources).toEqual([]);
          expect((yield* resolveCatalogAt(options)).entries).toMatchObject([
            { origin: "builtin", address: { name: "use-tack" } },
          ]);

          expect(yield* inspectSourcesAt(options)).toMatchObject([
            { origin: "builtin", registration, status: "healthy" },
          ]);
          expect(
            yield* Effect.flip(
              relocateSource(options, {
                registrationId: registration.id,
                sourcePath: canonicalPath,
              }),
            ),
          ).toBeInstanceOf(SourceRegistrationNotFoundError);
        }).pipe(Effect.provideService(Source, makeSourceService(random, fs, path, [registration])));
      }),
    ),
  );

  sourceIt.effect("deduplicates an older operator registration of the bundled directory", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const random = yield* SecureRandom.SecureRandom;
        const sourcePath = yield* createSource(root, "builtin");
        const registered = yield* registerSource(options, { sourcePath });
        const builtin = { ...registered.registration, id: "00000000-0000-4000-8000-000000000010" };
        const inspections = yield* inspectSourcesAt(options).pipe(
          Effect.provideService(Source, makeSourceService(random, fs, path, [builtin])),
        );
        expect(inspections).toMatchObject([
          { origin: "builtin", registration: builtin, status: "healthy" },
        ]);
        expect((yield* readState(options)).data.sources).toEqual([registered.registration]);
      }),
    ),
  );

  sourceIt.effect("reports an unavailable built-in source and recovers without registration", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const random = yield* SecureRandom.SecureRandom;
        const normal = yield* registerSource(options, {
          sourcePath: yield* createSource(root, "normal"),
        });
        const canonicalPath = path.join(yield* fs.realPath(root), "builtin");
        const builtin = { canonicalPath, id: "00000000-0000-4000-8000-000000000010" };
        yield* Effect.gen(function* () {
          expect(yield* inspectSourcesAt(options)).toMatchObject([
            { origin: "builtin", status: "unhealthy", issue: { code: "source-missing" } },
            { registration: normal.registration, status: "healthy" },
          ]);
          yield* createSource(root, "builtin");
          expect(yield* inspectSourcesAt(options)).toMatchObject([
            { origin: "builtin", registration: builtin, status: "healthy" },
            { registration: normal.registration, status: "healthy" },
          ]);
          expect((yield* readState(options)).data.sources).toEqual([normal.registration]);
        }).pipe(Effect.provideService(Source, makeSourceService(random, fs, path, [builtin])));
      }),
    ),
  );

  sourceIt.effect("rejects relocation of an operator source onto the bundled directory", () =>
    withStateFixture(({ options, root }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const random = yield* SecureRandom.SecureRandom;
        const canonicalPath = yield* fs.realPath(yield* createSource(root, "builtin"));
        const builtin = { canonicalPath, id: "00000000-0000-4000-8000-000000000010" };
        const normal = yield* registerSource(options, {
          sourcePath: yield* createSource(root, "normal"),
        });
        const result = yield* Effect.flip(
          relocateSource(options, {
            registrationId: normal.registration.id,
            sourcePath: canonicalPath,
          }),
        ).pipe(Effect.provideService(Source, makeSourceService(random, fs, path, [builtin])));
        expect(result).toBeInstanceOf(SourcePathConflictError);
        expect(result).toMatchObject({ conflictingRegistrationId: builtin.id });
        expect((yield* readState(options)).data.sources).toEqual([normal.registration]);
      }),
    ),
  );
});

it("gives an ordinary source named bundle- a label by the rules of any other, a bundle-provided source's included", () => {
  const bundle = {
    identity: "a".repeat(64),
    sourceKey: "tools",
    bindings: {},
    sourceKeys: {},
    files: [],
  };
  const provided = bundleSourceLabel(bundle);
  const healthy = (id: string, name: string, registration = {}): DeclaredSourceInspection => ({
    status: "healthy",
    declaration: { version: 1, name },
    registration: { id, canonicalPath: `/sources/${id}`, ...registration },
  });
  const [plain, bundled, later] = resolveSourceLabels([
    healthy("1", "bundle-y"),
    { ...healthy("2", "tools", { bundle }), origin: "bundle" },
    healthy("3", provided),
  ]);
  expect(plain).toMatchObject({ label: "bundle-y", labelOrigin: "declared" });
  expect(plain).not.toHaveProperty("labelIssues");
  // An ordinary source that declares a bundle-provided source's label takes it from both.
  for (const clashing of [bundled, later]) {
    expect(clashing).not.toHaveProperty("label");
    expect(clashing).toMatchObject({
      labelOrigin: "clashing",
      labelIssues: [{ code: "source-label-clash" }],
    });
  }
});
