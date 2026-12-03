import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { builtinModules } from "node:module";
import { build, type BuildOptions, type Metafile, type Plugin } from "esbuild";
import {
  buildCommit,
  effectFaults,
  inlinedPackages,
  isShippedFile,
  type Lockfile,
  lockedVersion,
  shippedWorkspaces,
  testSwitchFaults,
} from "./build-recipe.ts";
import { fixtureRemotesVariable } from "../apps/cli/src/platform/git/import-remote.ts";
import { crashAtVariable } from "../apps/cli/src/services/installation.ts";
import { nodeFloor, packageManifest, packageVersion } from "./package-manifest.ts";
import { extensionIds } from "../packages/definitions/src/extension/ids.ts";
import { publishedPackageName as packageName } from "../packages/definitions/src/shared/published-name.ts";
import { scriptApiDeclarations } from "../apps/cli/src/domain/execution/script-api-declarations.ts";
import { typesStub } from "../packages/extension-scripts/src/script-types.ts";
import { extensionManifests } from "../packages/definitions/src/extension/manifests.ts";

/** The docs extension's payload package, as its manifest names it. */
const docsPackageName = extensionManifests.docs.payloadPackage;

/**
 * Builds Tack as two plain npm packages that run on Node or Bun, into an empty directory. Both carry
 * the checkout's version.
 *
 * `cli/`, the package `@tackup/cli`:
 * - `dist/main.js` and the chunks it loads late, the CLI with `@tackup/core`, `@tackup/definitions`,
 *   each extension, the reader's in-process code (corpus, search, figure check, icons, the engine
 *   client), the script worker and every npm package they import inlined, so the package has no
 *   runtime dependency; an extension's chunk loads only while it is on, and takes Effect from the
 *   chunk the core loads: the build refuses a second copy of it, and an installed package that
 *   differs from the one `bun.lock` resolves;
 * - `dist/third-party-licenses.txt`, the license of each npm package it inlines;
 * - `dist/reader/visuals.tsx`, the reader's component module, which docs search reads when a page
 *   imports `@tackup/reader`;
 * - `dist/builtins/`, the built-in source and each extension's under `extensions/`, which the CLI copies to `TACK_BUILTINS_DIR` per version;
 * - `dist/script.js` and `dist/script.d.ts`, the Effect-free script API, which the worker provides to
 *   scripts under the package's name, kept as its own file so scripts never load the CLI;
 * - `dist/tack-env.d.ts`, the same declarations as an ambient module, so a source's editor knows the
 *   API without installing anything.
 *
 * `docs/`, the package `@tackup/docs`, the docs extension's payload that only `tack docs serve`
 * starts; the package manager installs it beside the CLI, which resolves it as a sibling:
 * - `dist/engine.js` and `dist/watcher.js`, the reader's process entry points, prebuilt because Node
 *   refuses to strip types under `node_modules`, with Effect and `@tackup/definitions` inlined so the
 *   package never installs Effect;
 * - `dist/`, the reader files Rspack compiles at serve time;
 * - the reader's npm dependencies, Rspress and Rspack among them, pinned to `bun.lock`.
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
  readonly license?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
};
const readManifest = (path: string): Manifest => {
  const manifest: Manifest = JSON.parse(readFileSync(path, "utf8"));
  return manifest;
};
const git = (args: ReadonlyArray<string>) =>
  spawnSync("git", args, { cwd: checkout, encoding: "utf8" }).stdout.trim();

const rootManifest = join(checkout, "package.json");
/** The version both packages carry, which an Experimental build takes from its environment. */
const version = packageVersion(
  readManifest(rootManifest).version ?? "0.0.0",
  process.env["TACK_PACKAGE_VERSION"],
);
const commit = buildCommit(checkout);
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
 * Each npm package of `names`, pinned to the version `bun.lock` resolves for the first shipped
 * workspace that declares it, and installed at that version. A name no shipped workspace declares
 * fails the build: a bundle imports a package its workspace never asked for.
 */
const pinned = (names: Iterable<string>) =>
  Object.fromEntries(
    [...new Set(names)].sort().map((name) => {
      const workspace = shippedWorkspaces.find(
        (candidate) =>
          readManifest(join(checkout, candidate, "package.json")).dependencies?.[name] !==
          undefined,
      );
      if (workspace === undefined) throw new Error(`No shipped workspace declares ${name}.`);
      const manifest = readManifest(join(checkout, workspace, "package.json"));
      return [
        name,
        lockedVersion(
          lockfile,
          manifest.name ?? workspace,
          name,
          installedVersion(workspace, name),
        ),
      ] as const;
    }),
  );

/** The npm package an import names, such as `@rspack/core` for `@rspack/core/dist/x.js`. */
const packageOf = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

/** The npm packages the outputs of one build import and leave external. */
const externalsOf = (metafile: Metafile) =>
  Object.values(metafile.outputs).flatMap((written) =>
    written.imports.flatMap((imported) =>
      imported.external === true &&
      imported.path.startsWith("node:") === false &&
      builtinModules.includes(imported.path) === false
        ? [packageOf(imported.path)]
        : [],
    ),
  );

/** Inlines Tack's own workspace packages and the packages `inlined` names; keeps the rest external. */
const externalPackages = (inlined: ReadonlyArray<string>): Plugin => ({
  name: "tack-external-packages",
  setup: (pluginBuild) => {
    pluginBuild.onResolve({ filter: /^[^./]/ }, (args) =>
      args.path.startsWith("@tackup/") || inlined.includes(packageOf(args.path))
        ? undefined
        : { path: args.path, external: true },
    );
  },
});

/** Gives the CLI's bundle this build's version: it reads its own from the root manifest. */
const stampVersion: Plugin = {
  name: "tack-stamp-version",
  setup: (pluginBuild) => {
    pluginBuild.onLoad({ filter: /[\\/]package\.json$/ }, ({ path }) =>
      path === rootManifest
        ? { contents: JSON.stringify({ ...readManifest(path), version }), loader: "json" }
        : undefined,
    );
  },
};

const shared = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: `node${nodeFloor}`,
  logLevel: "warning",
  metafile: true,
  absWorkingDir: checkout,
} satisfies BuildOptions;

// What the CLI inlines comes from the install, so each shipped workspace's install must match bun.lock.
shippedWorkspaces.forEach((workspace) => {
  const { name = workspace, dependencies = {} } = readManifest(
    join(checkout, workspace, "package.json"),
  );
  Object.keys(dependencies)
    .filter((dependency) => dependency.startsWith("@tackup/") === false)
    .forEach((dependency) =>
      lockedVersion(lockfile, name, dependency, installedVersion(workspace, dependency)),
    );
});

const cli = join(output, "cli");
const cliDist = join(cli, "dist");
const cliBuilds = [
  await build({
    ...shared,
    // Code splitting keeps each extension's modules in chunks beside `main.js` that load on first use.
    entryPoints: { main: join(checkout, "apps/cli/src/main.ts") },
    plugins: [stampVersion],
    outdir: cliDist,
    splitting: true,
    // An inlined CommonJS package requires Node's built-in modules, which an ES module has no way to.
    banner: {
      js: 'import { createRequire as tackCreateRequire } from "node:module"; const require = tackCreateRequire(import.meta.url);',
    },
    define: {
      __TACK_PACKAGE__: JSON.stringify(packageName),
      __TACK_ENTRY_POINT__: JSON.stringify("./main.js"),
      __TACK_BUILD_INFO__: JSON.stringify({ commit, ahead }),
      __TACK_READER_DIR__: JSON.stringify("./reader/"),
      __TACK_READER_PACKAGE__: JSON.stringify(docsPackageName),
      __TACK_SCRIPT_API__: JSON.stringify("./script.js"),
      __TACK_SCRIPT_LOADER__: JSON.stringify("./script-loader.js"),
    },
  }),
  await build({
    ...shared,
    entryPoints: [join(checkout, "packages/core/src/script-api.ts")],
    outfile: join(cliDist, "script.js"),
  }),
  // Node 22.12–22.14 load the worker's module hooks on their own thread, from their own file.
  await build({
    ...shared,
    entryPoints: [join(checkout, "packages/extension-scripts/src/platform/script-api-loader.ts")],
    outfile: join(cliDist, "script-loader.js"),
  }),
];
const cliMetafiles = cliBuilds.map(({ metafile }) => metafile);
const cliFaults = [
  ...cliMetafiles.flatMap(externalsOf).map((name) => `The CLI leaves ${name} external.`),
  ...effectFaults(cliMetafiles),
  ...testSwitchFaults(
    Object.fromEntries(
      cliMetafiles
        .flatMap(({ outputs }) => Object.keys(outputs))
        .map((file) => [file, readFileSync(join(checkout, file), "utf8")]),
    ),
    [fixtureRemotesVariable, crashAtVariable],
  ),
];
if (cliFaults.length > 0) throw new Error(cliFaults.join("\n"));
const lockedResolutions = new Set(
  Object.values(lockfile.packages).map(([resolution]) => resolution),
);
/** The license files of one package, as a package manager finds them: by name, whatever the case. */
const licenseTexts = (directory: string) =>
  readdirSync(directory)
    .filter((name) => /^(?:licen[cs]e|copying|notice)/i.test(name))
    .map((name) => readFileSync(join(directory, name), "utf8").trim());
writeFileSync(
  join(cliDist, "third-party-licenses.txt"),
  inlinedPackages(cliMetafiles)
    .map((directory) => {
      const manifest = readManifest(join(checkout, directory, "package.json"));
      const resolution = `${manifest.name}@${manifest.version}`;
      if (lockedResolutions.has(resolution) === false)
        throw new Error(
          `${resolution} is installed, but bun.lock does not resolve it. Run bun install --frozen-lockfile.`,
        );
      return [
        `${resolution} (${manifest.license ?? "no declared license"})`,
        ...licenseTexts(join(checkout, directory)),
      ].join("\n\n");
    })
    .join(`\n\n${"-".repeat(80)}\n\n`),
);
// The entry point keeps the source's Bun hashbang; the package's bin runs on Node by default.
const main = readFileSync(join(cliDist, "main.js"), "utf8");
writeFileSync(join(cliDist, "main.js"), `#!/usr/bin/env node\n${main.replace(/^#!.*\n/, "")}`);
chmodSync(join(cliDist, "main.js"), 0o755);
cpSync(join(checkout, "packages/reader/src/visuals.tsx"), join(cliDist, "reader/visuals.tsx"));
cpSync(join(checkout, "apps/cli/src/builtins"), join(cliDist, "builtins"), { recursive: true });
for (const id of extensionIds)
  cpSync(
    join(checkout, `packages/extension-${id}/builtin`),
    join(cliDist, "builtins/extensions", id),
    { recursive: true },
  );
writeFileSync(join(cliDist, "script.d.ts"), scriptApiDeclarations);
writeFileSync(
  join(cliDist, "tack-env.d.ts"),
  typesStub({ packageName, declarations: scriptApiDeclarations, version }),
);

const docs = join(output, "docs");
const docsDist = join(docs, "dist");
/** What the docs payload inlines: its own Effect, so the package never installs `effect`. */
const docsInlined = ["effect"];
await build({
  ...shared,
  plugins: [externalPackages(docsInlined)],
  entryPoints: ["engine", "watcher"].map((stem) =>
    join(checkout, `packages/reader/src/${stem}.ts`),
  ),
  outdir: docsDist,
  define: {
    __TACK_READER_DIR__: JSON.stringify("./"),
    __TACK_READER_ENTRY_EXTENSION__: JSON.stringify(".js"),
    __TACK_READER_EFFECT__: JSON.stringify("./vendor/effect.js"),
  },
});
// Rspack compiles the reader's runtime, components and styles from these sources at serve time.
cpSync(join(checkout, "packages/reader/src"), docsDist, { recursive: true, filter: isShippedFile });
// The pages import `effect`; they take this browser build of it, which the engine aliases.
await build({
  ...shared,
  platform: "browser",
  target: "es2022",
  minify: true,
  stdin: { contents: 'export * from "effect";', resolveDir: join(checkout, "packages/reader") },
  outfile: join(docsDist, "vendor/effect.js"),
});

/** The reader's npm dependencies but those the payload inlines: what its files import. */
const docsDependencies = pinned(
  Object.keys(
    readManifest(join(checkout, "packages/reader/package.json")).dependencies ?? {},
  ).filter((name) => name.startsWith("@tackup/") === false && docsInlined.includes(name) === false),
);

/** Writes one package's manifest, its README on npm and its license. */
const writePackage = (
  directory: string,
  readme: string,
  manifest: Readonly<Record<string, unknown>>,
) => {
  mkdirSync(directory, { recursive: true });
  cpSync(join(checkout, "LICENSE"), join(directory, "LICENSE"));
  cpSync(join(checkout, readme), join(directory, "README.md"));
  writeFileSync(
    join(directory, "package.json"),
    `${JSON.stringify(packageManifest(manifest, version), null, 2)}\n`,
  );
};
writePackage(cli, "apps/cli/npm-readme.md", {
  name: packageName,
  // The CLI workspace's description: the one sentence that says what Tack is, everywhere.
  description: readManifest(join(checkout, "apps/cli/package.json")).description,
  bin: { tack: "dist/main.js" },
  exports: { ".": { types: "./dist/script.d.ts", default: "./dist/script.js" } },
});
writePackage(docs, "packages/reader/npm-readme.md", {
  name: docsPackageName,
  description: `The docs reader that tack docs serve starts. Install it beside ${packageName}, at the same version.`,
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
