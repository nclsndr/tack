import { Schema } from "effect";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { importsOf, isTestCode, sourceFilesUnder } from "../support/imports.ts";
import { repositoryRoot } from "../support/paths.ts";

/** The charter: one row per workspace, read from the architecture skill's reference. */
const charterFile = ".ai/skills/tack-cli-architecture/references/packages.md";

/**
 * Imports by path into another workspace that stay, each under its reason. A new one is added here
 * only with a reason that a package export cannot serve.
 */
const allowedPaths: ReadonlyArray<string> = [
  // `release` jobs install no dependency, so they read dependency-free modules by path.
  "scripts/release/registry.ts -> packages/definitions/src/extension/manifests.ts",
  "scripts/release/registry.ts -> packages/definitions/src/shared/published-name.ts",
  // The CLI and the reader keep one YAML parser each; this test holds them to one verdict.
  "apps/cli/test/source/yaml-parsers-agree.unit.test.ts -> packages/docs/src/config.ts",
  // The evals' Tack scripts typecheck against the script API under the name Tack provides it by.
  "evals/tsconfig.json -> packages/core/src/script-api.ts",
  // The package builds and a source run must compute the reader cache key, and choose the
  // files that ship, by one rule each. `scripts` may depend on no workspace package, so no export
  // can reach it: the build reads the two rules by path.
  "scripts/package/packages.ts -> packages/docs/src/corpus/cache-key.ts",
  "scripts/package/docs-package.ts -> packages/definitions/src/shared/shipped-file.ts",
  // The repository checks hold a script's or the CLI's rule against the files it governs, and
  // neither `scripts` nor the CLI exports that rule.
  "test/repo/readme-badges.repo.test.ts -> scripts/package/manifest.ts",
  "test/repo/version-lockstep.repo.test.ts -> apps/cli/src/domain/state/state-format.ts",
  "test/repo/version-lockstep.repo.test.ts -> scripts/version/lockstep.ts",
  "test/repo/version-lockstep.repo.test.ts -> scripts/version/state-format.ts",
];

/**
 * Imports by path into another workspace that are still to fix. The list only shrinks: a fix
 * deletes its line, and the test fails on a line that no longer matches an import.
 */
const pathBaseline: ReadonlyArray<string> = [
  "apps/cli/test/repo/guidance-commands.repo.test.ts -> scripts/guidance/drift.ts",
  "apps/cli/test/repo/guidance-drift.repo.test.ts -> scripts/guidance/drift.ts",
  "apps/cli/test/script/scripts-types.host.test.ts -> scripts/generate/script-api-declarations.ts",
  "scripts/generate/command-reference.command.ts -> apps/website/components/command-groups.ts",
  "scripts/generate/command-reference.command.ts -> apps/website/components/command-reference.ts",
  "scripts/generate/figure-reference.command.ts -> packages/docs/src/figures/reference.ts",
  "scripts/generate/icon-catalog.command.ts -> packages/docs/src/icons/catalog-builder.ts",
  "scripts/generate/icon-catalog.command.ts -> packages/docs/src/icons/curated.ts",
  "scripts/generate/shared-helpers.command.ts -> test/support/function-scan.ts",
  "scripts/package/cli-package.ts -> apps/cli/src/domain/execution/script-api-declarations.ts",
  "scripts/package/cli-package.ts -> apps/cli/src/platform/git/import-remote.ts",
  "scripts/package/cli-package.ts -> apps/cli/src/services/installation.ts",
  "scripts/package/cli-package.ts -> packages/definitions/src/extension/ids.ts",
  "scripts/package/cli-package.ts -> packages/definitions/src/extension/manifests.ts",
  "scripts/package/cli-package.ts -> packages/definitions/src/shared/published-name.ts",
  "scripts/package/cli-package.ts -> packages/extension-scripts/src/script-types.ts",
  "scripts/package/docs-package.ts -> packages/definitions/src/shared/published-name.ts",
];

const ManifestSchema = Schema.Struct({
  name: Schema.String,
  dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  devDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  exports: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

const TsconfigSchema = Schema.Struct({
  compilerOptions: Schema.optionalKey(
    Schema.Struct({
      paths: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String))),
    }),
  ),
});

const RootManifestSchema = Schema.Struct({
  workspaces: Schema.Struct({ packages: Schema.Array(Schema.String) }),
});

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(join(repositoryRoot, path), "utf8"));

/** The workspace folders the root manifest lists, expanding each `folder/*` pattern. */
const workspaceFolders = Schema.decodeUnknownSync(RootManifestSchema)(
  readJson("package.json"),
).workspaces.packages.flatMap((pattern) =>
  pattern.endsWith("/*") === true
    ? readdirSync(join(repositoryRoot, pattern.slice(0, -2)), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() === true)
        .map((entry) => `${pattern.slice(0, -2)}/${entry.name}`)
        .filter((folder) => existsSync(join(repositoryRoot, folder, "package.json")) === true)
    : [pattern],
);

const workspaces = workspaceFolders.map((folder) => {
  const manifest = Schema.decodeUnknownSync(ManifestSchema)(readJson(`${folder}/package.json`));
  return {
    folder,
    name: manifest.name,
    runtime: Object.keys(manifest.dependencies ?? {}),
    declared: [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ].filter((name) => name.startsWith("@tackup/") === true),
    exported: Object.keys(manifest.exports ?? {}),
  };
});

/** The workspace folder a repository path sits in, or `undefined` outside every workspace. */
const workspaceOf = (path: string) =>
  workspaceFolders.find((folder) => path.startsWith(`${folder}/`) === true);

/** The cells of one Markdown table row, trimmed, without the outer pipes. */
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

/** The charter's rows: the workspace folder and the workspace packages it may depend on. */
const charter = (() => {
  const lines = readFileSync(join(repositoryRoot, charterFile), "utf8").split("\n");
  const header = lines.findIndex((line) => line.startsWith("| Workspace |") === true);
  const columns = cellsOf(lines[header] ?? "");
  const folderColumn = columns.indexOf("Workspace");
  const allowedColumn = columns.indexOf("May depend on");
  const rows = lines.slice(header + 2);
  return rows
    .slice(
      0,
      rows.findIndex((line) => line.startsWith("|") === false),
    )
    .map(cellsOf)
    .map((cells) => ({
      folder: (cells[folderColumn] ?? "").replaceAll("`", ""),
      allowed: [...(cells[allowedColumn] ?? "").matchAll(/`(@tackup\/[^`]+)`/g)].map(
        (match) => match[1] ?? "",
      ),
    }));
})();

const allowedFor = (folder: string) => charter.find((row) => row.folder === folder)?.allowed ?? [];

/** A path from the repository root, with forward slashes. */
const fromRoot = (path: string) => relative(repositoryRoot, path).replaceAll("\\", "/");

const files = workspaces.flatMap((workspace) =>
  sourceFilesUnder(join(repositoryRoot, workspace.folder)).map((path) => ({
    path: fromRoot(path),
    workspace,
    specifiers: importsOf(path),
  })),
);

/** The package a bare `@tackup/` specifier names. */
const packageOf = (specifier: string) => specifier.split("/").slice(0, 2).join("/");

/** The `exports` key a `@tackup/` specifier asks for: `.` or `./` and the rest of the path. */
const subpathOf = (specifier: string) => {
  const rest = specifier.split("/").slice(2).join("/");
  return rest === "" ? "." : `./${rest}`;
};

/** Each `paths` alias of a workspace's `tsconfig.json`, as the repository paths it points to. */
const aliasTargets = workspaces.flatMap(({ folder }) => {
  const config = join(repositoryRoot, folder, "tsconfig.json");
  if (existsSync(config) === false) return [];
  const paths =
    Schema.decodeUnknownSync(TsconfigSchema)(Bun.JSONC.parse(readFileSync(config, "utf8")))
      .compilerOptions?.paths ?? {};
  return Object.values(paths)
    .flat()
    .map((target) => ({
      path: `${folder}/tsconfig.json`,
      workspace: folder,
      target: fromRoot(resolve(dirname(config), target)),
    }));
});

describe("the workspace charter", () => {
  it("gives every workspace one row in the charter", () => {
    expect(charter.map((row) => row.folder).toSorted()).toEqual(workspaceFolders.toSorted());
    expect(
      charter.flatMap((row) =>
        row.allowed.filter((name) => workspaces.some((other) => other.name === name) === false),
      ),
    ).toEqual([]);
  });

  it("declares only the workspace dependencies its row allows", () => {
    expect(
      workspaces.flatMap(({ folder, declared }) =>
        declared
          .filter((name) => allowedFor(folder).includes(name) === false)
          .map((name) => `${folder} -> ${name}`),
      ),
    ).toEqual([]);
  });

  it("imports only the workspace packages it declares", () => {
    expect(
      files.flatMap(({ path, workspace, specifiers }) =>
        specifiers
          .filter((specifier) => specifier.startsWith("@tackup/") === true)
          .map(packageOf)
          .filter((name) => name !== workspace.name && workspace.declared.includes(name) === false)
          .map((name) => `${path} -> ${name}`),
      ),
    ).toEqual([]);
  });

  it("imports a workspace package only through a path its exports name", () => {
    // A Tack script imports the script API by its published name; Tack provides it at run time.
    expect(
      files
        .filter(({ path }) => path.endsWith(".script.ts") === false)
        .flatMap(({ path, specifiers }) =>
          specifiers.flatMap((specifier) => {
            const target = workspaces.find(({ name }) => name === packageOf(specifier));
            return target === undefined || target.exported.includes(subpathOf(specifier)) === true
              ? []
              : [`${path} -> ${specifier}`];
          }),
        ),
    ).toEqual([]);
  });

  it("reaches no other workspace's files by path", () => {
    const reaches = [
      ...files.flatMap(({ path, workspace, specifiers }) =>
        specifiers
          .filter((specifier) => specifier.startsWith(".") === true)
          .map((specifier) => ({
            path,
            workspace: workspace.folder,
            target: fromRoot(resolve(repositoryRoot, dirname(path), specifier)),
          })),
      ),
      ...aliasTargets,
    ].flatMap(({ path, workspace, target }) => {
      const owner = workspaceOf(target);
      return owner === undefined || owner === workspace ? [] : [`${path} -> ${target}`];
    });

    expect([...new Set(reaches)].toSorted()).toEqual([...allowedPaths, ...pathBaseline].toSorted());
  });

  it("keeps the test kit a dev dependency that only tests import", () => {
    const testKit = "@tackup/test-kit";
    expect([
      ...workspaces
        .filter(({ runtime }) => runtime.includes(testKit) === true)
        .map(({ folder }) => `${folder}/package.json lists ${testKit} in dependencies`),
      ...files
        .filter(({ path }) => isTestCode(path) === false)
        .filter(({ specifiers }) => specifiers.some((s) => packageOf(s) === testKit) === true)
        .map(({ path }) => `${path} imports ${testKit}`),
    ]).toEqual([]);
  });
});
