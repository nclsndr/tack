import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { build, type BuildOptions, type Plugin } from "esbuild";
import { buildCommit, isShippedFile, type Lockfile, lockedVersion } from "./build-recipe.ts";
import { publishedPackageName as packageName } from "../apps/cli/src/domain/execution/published-name.ts";
import { docsPackageName } from "../apps/cli/src/domain/self/packages.ts";
import { scriptApiDeclarations } from "../apps/cli/src/domain/execution/script-api-declarations.ts";
import { typesStub } from "../apps/cli/src/features/execution/script-types.ts";

/**
 * Builds Tack as two plain npm packages that run on Node or Bun, into an empty directory:
 *
 * `cli/`, the package `@tackup/cli`, with no dependencies:
 * - `dist/main.js` and the chunks it loads late: the CLI with Effect, `@tackup/core`, the reader's
 *   host code, its search and figure check, the script worker and every other JavaScript package
 *   they import, inlined and minified;
 * - `dist/reader/visuals.tsx`, the reader's component module, which docs search reads when a page
 *   imports `@tackup/reader`;
 * - `dist/builtins/`, the built-in source, which the CLI copies to `TACK_BUILTINS_DIR` per version;
 * - `dist/script.js` and `dist/script.d.ts`, the Effect-free script API, which the worker provides to
 *   scripts under the package's name, kept as its own file so scripts never load the CLI;
 * - `dist/script-loader.js`, the module hooks Node 22.12–22.14 load on their own thread;
 * - `dist/tack-env.d.ts`, the same declarations as an ambient module, so a source's editor knows the
 *   API without installing anything.
 *
 * `docs/`, the package `@tackup/docs`, the docs reader engine that only `tack docs serve` starts.
 * The package manager installs it beside the CLI, which resolves it as a sibling:
 * - `dist/`, the reader files Rspack compiles at serve time, with prebuilt `engine.js` and
 *   `watcher.js` process entry points (Node refuses to strip types under `node_modules`);
 * - its npm dependencies, Rspress and Rspack among them, pinned to the versions `bun.lock` resolves.
 *
 * Both carry the checkout's version. Every dependency the build reads, inlined or pinned, must be
 * installed at the version `bun.lock` resolves, so a stale `node_modules` never ships.
 *
 * Usage: bun scripts/build-package.ts <absolute output directory>
 */
const [output] = process.argv.slice(2);
if (output === undefined || isAbsolute(output) === false || existsSync(output) === true)
  throw new Error("Pass an absolute output directory that does not exist yet.");

const checkout = dirname(import.meta.dirname);

type Manifest = {
  readonly name?: string;
  readonly version?: string;
  readonly description?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
};
const readManifest = (path: string): Manifest => {
  const manifest: Manifest = JSON.parse(readFileSync(path, "utf8"));
  return manifest;
};
const git = (args: ReadonlyArray<string>) =>
  spawnSync("git", args, { cwd: checkout, encoding: "utf8" }).stdout.trim();

const version = readManifest(join(checkout, "package.json")).version ?? "0.0.0";
const commit = buildCommit(checkout, 12);
const ahead = Number.parseInt(git(["rev-list", "--count", "origin/main..HEAD"]) || "0", 10);

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `bun.lock` is Bun's own JSONC format; `lockedVersion` checks each entry it reads.
const lockfile = Bun.JSONC.parse(readFileSync(join(checkout, "bun.lock"), "utf8")) as Lockfile;

/** The version of a dependency installed for one workspace. */
const installedVersion = (workspace: string, name: string) => {
  const candidates = [
    join(checkout, workspace, "node_modules"),
    join(checkout, "node_modules"),
  ].map((directory) => join(directory, name, "package.json"));
  const found = candidates.find((path) => existsSync(path));
  if (found === undefined) throw new Error(`${name} is not installed for ${workspace}.`);
  return readManifest(found).version ?? "";
};

/**
 * The npm dependencies of workspaces, each at the version `bun.lock` resolves and installed at it,
 * with the first workspace's version winning.
 */
const lockedDependencies = (workspaces: ReadonlyArray<string>) =>
  Object.fromEntries(
    workspaces
      .flatMap((workspace) => {
        const manifest = readManifest(join(checkout, workspace, "package.json"));
        return Object.keys(manifest.dependencies ?? {})
          .filter((name) => name.startsWith("@tackup/") === false)
          .map(
            (name) =>
              [
                name,
                lockedVersion(
                  lockfile,
                  manifest.name ?? workspace,
                  name,
                  installedVersion(workspace, name),
                ),
              ] as const,
          );
      })
      .filter(([name], index, all) => all.findIndex(([other]) => other === name) === index)
      .sort(([left], [right]) => left.localeCompare(right)),
  );

// The CLI inlines these workspaces' dependencies, so they are checked even though none is pinned.
lockedDependencies(["apps/cli", "packages/core", "packages/reader"]);
/** What the docs package installs: the reader's dependencies, which its engine and files import. */
const docsDependencies = lockedDependencies(["packages/reader"]);

/** Inlines Tack's own workspace packages and keeps every npm package external. */
const externalPackages: Plugin = {
  name: "tack-external-packages",
  setup: (pluginBuild) => {
    pluginBuild.onResolve({ filter: /^[^./]/ }, (args) =>
      args.path.startsWith("@tackup/") ? undefined : { path: args.path, external: true },
    );
  },
};

const shared = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22.12",
  logLevel: "warning",
} satisfies BuildOptions;

/**
 * Inlined CommonJS packages call `require` for Node's built-in modules, which an ES module lacks;
 * each output file gets its own, under the name esbuild's `require` shim looks for.
 */
const requireShim =
  'import { createRequire as __tackCreateRequire } from "node:module"; const require = __tackCreateRequire(import.meta.url);';

const cli = join(output, "cli");
const cliDist = join(cli, "dist");
// Code splitting keeps each command's modules in chunks beside `main.js` that load on first use;
// the hooks module shares its compiler chunk with the worker.
await build({
  ...shared,
  entryPoints: {
    main: join(checkout, "apps/cli/src/main.ts"),
    "script-loader": join(checkout, "apps/cli/src/platform/execution/script-api-loader.ts"),
  },
  outdir: cliDist,
  splitting: true,
  minify: true,
  keepNames: true,
  banner: { js: requireShim },
  define: {
    __TACK_PACKAGE__: JSON.stringify(packageName),
    __TACK_ENTRY_POINT__: JSON.stringify("./main.js"),
    __TACK_BUILD_INFO__: JSON.stringify({ commit, ahead }),
    __TACK_READER_DIR__: JSON.stringify("./reader/"),
    __TACK_READER_PACKAGE__: JSON.stringify(docsPackageName),
    __TACK_SCRIPT_API__: JSON.stringify("./script.js"),
    __TACK_SCRIPT_LOADER__: JSON.stringify("./script-loader.js"),
  },
});
// The entry point keeps the source's Bun hashbang; the package's bin runs on Node by default.
const main = readFileSync(join(cliDist, "main.js"), "utf8");
writeFileSync(join(cliDist, "main.js"), `#!/usr/bin/env node\n${main.replace(/^#!.*\n/, "")}`);
chmodSync(join(cliDist, "main.js"), 0o755);
cpSync(join(checkout, "packages/reader/src/visuals.tsx"), join(cliDist, "reader/visuals.tsx"));
cpSync(join(checkout, "apps/cli/src/builtins"), join(cliDist, "builtins"), { recursive: true });
await build({
  ...shared,
  entryPoints: [join(checkout, "packages/core/src/script-api.ts")],
  outfile: join(cliDist, "script.js"),
});
writeFileSync(join(cliDist, "script.d.ts"), scriptApiDeclarations);
writeFileSync(join(cliDist, "tack-env.d.ts"), typesStub(version));

const docs = join(output, "docs");
const docsDist = join(docs, "dist");
await build({
  ...shared,
  plugins: [externalPackages],
  entryPoints: ["engine", "watcher"].map((stem) =>
    join(checkout, `packages/reader/src/${stem}.ts`),
  ),
  outdir: docsDist,
  define: {
    __TACK_READER_DIR__: JSON.stringify("./"),
    __TACK_READER_ENTRY_EXTENSION__: JSON.stringify(".js"),
  },
});
// Rspack compiles the reader's runtime, components and styles from these sources at serve time.
cpSync(join(checkout, "packages/reader/src"), docsDist, { recursive: true, filter: isShippedFile });

/** Writes one package's manifest and license. */
const writePackage = (directory: string, manifest: Readonly<Record<string, unknown>>) => {
  mkdirSync(directory, { recursive: true });
  cpSync(join(checkout, "LICENSE"), join(directory, "LICENSE"));
  writeFileSync(
    join(directory, "package.json"),
    `${JSON.stringify(
      {
        ...manifest,
        version,
        license: "MIT",
        type: "module",
        files: ["dist"],
        engines: { node: ">=22.12" },
      },
      null,
      2,
    )}\n`,
  );
};
writePackage(cli, {
  name: packageName,
  // The CLI workspace's description: the one sentence that says what Tack is, everywhere.
  description: readManifest(join(checkout, "apps/cli/package.json")).description,
  bin: { tack: "dist/main.js" },
  exports: { ".": { types: "./dist/script.d.ts", default: "./dist/script.js" } },
});
writePackage(docs, {
  name: docsPackageName,
  description: `The docs reader engine that tack docs serve starts. Install it beside ${packageName}, at the same version.`,
  exports: {
    "./package.json": "./package.json",
    "./engine": "./dist/engine.js",
    "./watcher": "./dist/watcher.js",
  },
  dependencies: docsDependencies,
});
process.stdout.write(
  `${JSON.stringify({
    output,
    packages: { [packageName]: cli, [docsPackageName]: docs },
    version,
    commit,
    ahead,
  })}\n`,
);
