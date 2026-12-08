import { expectWriterGuarded, withStateFixture } from "#test/support/state-fixture.ts";
import { faultyFileSystem, platformTestError } from "#test/support/faults.ts";
import { LiveTestLayer, provideTestFileSystem } from "#test/support/live-test-layer.ts";
import { expect, it } from "@effect/vitest";
import { projectFoldersIn } from "@tackup/definitions";
import { Effect, FileSystem, Path } from "effect";
import { fileURLToPath } from "node:url";
import { readState } from "../../services/state-store.ts";
import {
  ProjectNotFoundError,
  ProjectStorageError,
  ProjectValidationError,
} from "../projects/project.ts";
import { ProjectFolderTakenError, ProjectNameTakenError, renameProject } from "./project-rename.ts";

/** A state fixture of format 1, by name. */
const stateFixture = (name: string) =>
  fileURLToPath(new URL(`../../domain/state/fixtures/format-1/${name}.state`, import.meta.url));

/** A state of every collection, whose project `alpha` has picks, docs settings and links. */
const fullState = stateFixture("full");

/** Every path in a JSON value whose string is exactly `value`. */
const pathsHolding = (json: unknown, value: string, at = "$"): ReadonlyArray<string> =>
  typeof json === "string"
    ? json === value
      ? [at]
      : []
    : Array.isArray(json)
      ? json.flatMap((item, index) => pathsHolding(item, value, `${at}[${index}]`))
      : typeof json === "object" && json !== null
        ? Object.entries(json).flatMap(([key, item]) => pathsHolding(item, value, `${at}.${key}`))
        : [];

/**
 * Seeds a state, the full one unless another is given, with a fixed profile application on
 * `alpha`, and a reviews folder of `alpha` in every folder the extensions key by project name.
 */
const seed = Effect.fnUntraced(function* (
  statePath: string,
  stateDirectory: string,
  state: string = fullState,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const document = JSON.parse(yield* fileSystem.readFileString(state));
  // The writer settles prepared actions before any command, so the rename meets none.
  delete document.data.journal;
  document.data.profileApplications = [
    {
      namespace: { _tag: "project", projectName: "alpha" },
      profileName: "team",
      sourceRegistrationId: "21380456-fa78-4ed4-95ae-110da2a6d41c",
      direct: [],
      inventory: [],
      targets: [],
    },
  ];
  yield* fileSystem.writeFileString(statePath, JSON.stringify(document));
  const folders = projectFoldersIn(stateDirectory).map((folderOf) => folderOf("alpha"));
  yield* Effect.forEach(folders, (folder) =>
    fileSystem
      .makeDirectory(`${folder}/pending`, { recursive: true })
      .pipe(Effect.andThen(fileSystem.writeFileString(`${folder}/pending/one.json`, "{}"))),
  );
  return folders;
});

it.layer(LiveTestLayer)("project rename", (renameIt) => {
  renameIt.effect("carries every record of the name, and its folders, to the new name", () =>
    withStateFixture(({ options, stateDirectory, statePath }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folders = yield* seed(statePath, stateDirectory);
        const before = yield* readState(options);

        const { renaming: renamed } = yield* renameProject(options, {
          name: "alpha",
          newName: "beta",
          apply: true,
        });
        const after = yield* readState(options);

        expect(pathsHolding(before, "alpha").length).toBeGreaterThan(5);
        expect(pathsHolding(after, "alpha")).toEqual([]);
        expect(after.data.projects.map((project) => project.name)).toEqual([
          "beta",
          "omega",
          "zeta",
        ]);
        // Nothing but the name changed: renaming back gives the state it started from.
        yield* renameProject(options, { name: "beta", newName: "alpha", apply: true });
        expect(yield* readState(options)).toEqual(before);
        yield* renameProject(options, { name: "alpha", newName: "beta", apply: true });

        const moved = projectFoldersIn(stateDirectory).map((folderOf) => folderOf("beta"));
        expect(renamed).toMatchObject({
          previousName: "alpha",
          renamed: true,
          project: { name: "beta", roots: ["/work/alpha", "/work/alpha-wt"] },
          movedFolders: folders.map((from, index) => ({ from, to: moved[index] })),
        });
        for (const folder of moved)
          expect(yield* fileSystem.readFileString(`${folder}/pending/one.json`)).toBe("{}");
        for (const folder of folders) expect(yield* fileSystem.exists(folder)).toBe(false);
      }),
    ),
  );

  renameIt.effect.each([
    { name: "alpha", state: "full" },
    { name: "omega", state: "full" },
    { name: "zeta", state: "full" },
    // An agent pick and its link record, which a sync would otherwise rebuild unnoticed.
    { name: "alpha", state: "agents" },
  ])(
    "leaves no record under the old name of project $name in the $state state",
    ({ name, state }) =>
      withStateFixture(({ options, stateDirectory, statePath }) =>
        Effect.gen(function* () {
          yield* seed(statePath, stateDirectory, stateFixture(state));
          const before = yield* readState(options);

          yield* renameProject(options, { name, newName: "renamed", apply: true });
          const after = yield* readState(options);

          expect(pathsHolding(after, name)).toEqual([]);
          // Each record of the old name now holds the new one: none was dropped.
          expect(pathsHolding(after, "renamed")).toHaveLength(pathsHolding(before, name).length);
        }),
      ),
  );

  renameIt.effect("finishes a rename that stopped after moving the folders", () =>
    withStateFixture(({ options, stateDirectory, statePath }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const folders = yield* seed(statePath, stateDirectory);
        const moved = projectFoldersIn(stateDirectory).map((folderOf) => folderOf("beta"));
        for (const [index, folder] of folders.entries()) {
          const target = moved[index] ?? "";
          yield* fileSystem.makeDirectory(path.dirname(target), { recursive: true });
          yield* fileSystem.rename(folder, target);
        }

        const { renaming: renamed } = yield* renameProject(options, {
          name: "alpha",
          newName: "beta",
          apply: true,
        });

        expect(renamed).toMatchObject({ renamed: true, movedFolders: [] });
        expect(pathsHolding(yield* readState(options), "alpha")).toEqual([]);
        for (const folder of moved)
          expect(yield* fileSystem.readFileString(`${folder}/pending/one.json`)).toBe("{}");
      }),
    ),
  );

  renameIt.effect("changes nothing when the new name is the name", () =>
    withStateFixture(({ options, stateDirectory, statePath }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folders = yield* seed(statePath, stateDirectory);
        const before = yield* readState(options);

        const { renaming: renamed } = yield* renameProject(options, {
          name: "alpha",
          newName: "alpha",
          apply: true,
        });

        expect(renamed).toMatchObject({ renamed: false, movedFolders: [] });
        expect(yield* readState(options)).toEqual(before);
        for (const folder of folders) expect(yield* fileSystem.exists(folder)).toBe(true);
      }),
    ),
  );

  renameIt.effect.each([
    {
      case: "an unknown name",
      request: { name: "missing", newName: "beta" },
      error: ProjectNotFoundError,
      code: "project-not-found",
    },
    {
      case: "a name another project has",
      request: { name: "alpha", newName: "omega" },
      error: ProjectNameTakenError,
      code: "project-name-taken",
    },
    {
      case: "an invalid new name",
      request: { name: "alpha", newName: "Not A Name" },
      error: ProjectValidationError,
      code: "project-name-invalid",
    },
    {
      case: "a folder the new name holds already",
      request: { name: "alpha", newName: "beta" },
      takenFolder: true,
      error: ProjectFolderTakenError,
      code: "project-folder-taken",
    },
  ])("refuses $case and changes nothing", ({ request, error, code, takenFolder }) =>
    withStateFixture(({ options, stateDirectory, statePath }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folders = yield* seed(statePath, stateDirectory);
        const taken = projectFoldersIn(stateDirectory).map((folderOf) => folderOf("beta"));
        if (takenFolder === true)
          yield* Effect.forEach(taken, (folder) =>
            fileSystem.makeDirectory(folder, { recursive: true }),
          );
        const before = yield* readState(options);

        const refusal = yield* Effect.flip(renameProject(options, { ...request, apply: true }));

        expect(refusal).toBeInstanceOf(error);
        expect(refusal).toMatchObject({ code });
        expect(yield* readState(options)).toEqual(before);
        for (const folder of folders)
          expect(yield* fileSystem.readFileString(`${folder}/pending/one.json`)).toBe("{}");
      }),
    ),
  );

  renameIt.effect("reports a folder it cannot move and keeps the old name", () =>
    withStateFixture(({ options, stateDirectory, statePath }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folders = yield* seed(statePath, stateDirectory);
        const before = yield* readState(options);

        const failure = yield* provideTestFileSystem(
          Effect.flip(renameProject(options, { name: "alpha", newName: "beta", apply: true })),
          yield* faultyFileSystem({
            rename: (fromPath) =>
              folders.includes(fromPath) ? platformTestError("rename", fromPath) : undefined,
          }),
        );

        expect(failure).toBeInstanceOf(ProjectStorageError);
        expect(failure).toMatchObject({ operation: "move project folder", path: folders[0] });
        expect(yield* readState(options)).toEqual(before);
        for (const folder of folders) expect(yield* fileSystem.exists(folder)).toBe(true);
      }),
    ),
  );

  renameIt.effect("renames under the state lock", () =>
    withStateFixture(({ options, stateDirectory, statePath }) =>
      Effect.gen(function* () {
        yield* seed(statePath, stateDirectory);
        yield* expectWriterGuarded(
          stateDirectory,
          renameProject(options, { name: "alpha", newName: "beta", apply: true }),
        );
        expect((yield* readState(options)).data.projects[0]?.name).toBe("alpha");
      }),
    ),
  );
});
