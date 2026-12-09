import { chmodSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { scriptApiDeclarations } from "../../apps/cli/src/domain/execution/script-api-declarations.ts";
import { fixtureRemotesVariable } from "../../apps/cli/src/platform/git/import-remote.ts";
import { crashAtVariable } from "../../apps/cli/src/services/installation.ts";
import { extensionIds } from "../../packages/definitions/src/extension/ids.ts";
import { extensionManifests } from "../../packages/definitions/src/extension/manifests.ts";
import { publishedPackageName } from "../../packages/definitions/src/shared/published-name.ts";
import { typesStub } from "../../packages/extension-scripts/src/script-types.ts";
import { checkout } from "../shared/checkout.ts";
import { bundleOptions, stampVersion } from "./bundling.ts";
import { readManifest } from "./installed.ts";
import { thirdPartyLicenses } from "./licenses.ts";
import type { Lockfile } from "./lockfile.ts";
import { effectFaults, externalPackagesOf, inlinedPackages } from "./metafile.ts";
import { testSwitchFaults } from "./test-switches.ts";

/** What a build stamps into the CLI. */
export type BuildStamp = {
  readonly version: string;
  readonly commit: string;
  readonly ahead: number;
  /** The reader code's digest, the key of a reader cache both packages read and write. */
  readonly readerCacheKey: string;
};

/** Bundles the CLI's entry point and its script API. */
const bundle = async (dist: string, { version, commit, ahead, readerCacheKey }: BuildStamp) => [
  await build({
    ...bundleOptions,
    // Code splitting keeps each extension's modules in chunks beside `main.js` that load on first use.
    entryPoints: { main: join(checkout, "apps/cli/src/main.ts") },
    plugins: [stampVersion(version)],
    outdir: dist,
    splitting: true,
    // An inlined CommonJS package requires Node's built-in modules, which an ES module has no way to.
    banner: {
      js: 'import { createRequire as tackCreateRequire } from "node:module"; const require = tackCreateRequire(import.meta.url);',
    },
    define: {
      __TACK_PACKAGE__: JSON.stringify(publishedPackageName),
      __TACK_ENTRY_POINT__: JSON.stringify("./main.js"),
      __TACK_BUILD_INFO__: JSON.stringify({ commit, ahead }),
      __TACK_READER_DIR__: JSON.stringify("./reader/"),
      __TACK_READER_PACKAGE__: JSON.stringify(extensionManifests.docs.payloadPackage),
      __TACK_SCRIPT_API__: JSON.stringify("./script.js"),
      __TACK_READER_CACHE_KEY__: JSON.stringify(readerCacheKey),
    },
  }),
  await build({
    ...bundleOptions,
    entryPoints: [join(checkout, "packages/core/src/script-api.ts")],
    outfile: join(dist, "script.js"),
  }),
];

/**
 * Builds `@tackup/cli` into a folder:
 * - `dist/main.js` and the chunks it loads late, the CLI with `@tackup/core`, `@tackup/definitions`,
 *   each extension, the reader's in-process code (corpus, search, figure check, icons, the engine
 *   client), the script worker and every npm package they import inlined, so the package has no
 *   runtime dependency; an extension's chunk loads only while it is on, and takes Effect from the
 *   chunk the core loads: the build refuses a second copy of it, and an installed package that
 *   differs from the one `bun.lock` resolves;
 * - `dist/third-party-licenses.txt`, the license of each npm package it inlines;
 * - `dist/reader/visuals.tsx`, the reader's component module, which docs search reads when a page
 *   imports `@tackup/docs`;
 * - `dist/builtins/`, the built-in source and each extension's under `extensions/`, which the CLI
 *   copies to `TACK_BUILTINS_DIR` per version;
 * - `dist/script.js` and `dist/script.d.ts`, the Effect-free script API, which the worker provides to
 *   scripts under the package's name, kept as its own file so scripts never load the CLI;
 * - `dist/tack-env.d.ts`, the same declarations as an ambient module, so a source's editor knows the
 *   API without installing anything.
 *
 * @returns The package's own manifest fields.
 */
export const buildCliPackage = async (
  folder: string,
  stamp: BuildStamp,
  lockfile: Lockfile,
): Promise<Readonly<Record<string, unknown>>> => {
  const dist = join(folder, "dist");
  const metafiles = (await bundle(dist, stamp)).map(({ metafile }) => metafile);
  const outputs: Readonly<Record<string, string>> = Object.fromEntries(
    metafiles
      .flatMap(({ outputs: written }) => Object.keys(written))
      .map((file) => [file, readFileSync(join(checkout, file), "utf8")]),
  );
  const faults = [
    ...metafiles.flatMap(externalPackagesOf).map((name) => `The CLI leaves ${name} external.`),
    ...effectFaults(metafiles),
    ...testSwitchFaults(outputs, [fixtureRemotesVariable, crashAtVariable]),
    // Without it, search could not read the facts the payload's reader keeps.
    ...(Object.values(outputs).some((text) => text.includes(stamp.readerCacheKey)) === true
      ? []
      : ["The CLI does not carry the reader cache key."]),
  ];
  if (faults.length > 0) throw new Error(faults.join("\n"));

  writeFileSync(
    join(dist, "third-party-licenses.txt"),
    thirdPartyLicenses(inlinedPackages(metafiles), lockfile),
  );
  // The entry point keeps the source's Bun hashbang; the package's bin runs on Node by default.
  const main = readFileSync(join(dist, "main.js"), "utf8");
  writeFileSync(join(dist, "main.js"), `#!/usr/bin/env node\n${main.replace(/^#!.*\n/, "")}`);
  chmodSync(join(dist, "main.js"), 0o755);
  cpSync(join(checkout, "packages/docs/src/visuals.tsx"), join(dist, "reader/visuals.tsx"));
  cpSync(join(checkout, "apps/cli/src/builtins"), join(dist, "builtins"), { recursive: true });
  extensionIds.forEach((id) =>
    cpSync(
      join(checkout, `packages/extension-${id}/builtin`),
      join(dist, "builtins/extensions", id),
      { recursive: true },
    ),
  );
  writeFileSync(join(dist, "script.d.ts"), scriptApiDeclarations);
  writeFileSync(
    join(dist, "tack-env.d.ts"),
    typesStub({
      packageName: publishedPackageName,
      declarations: scriptApiDeclarations,
      version: stamp.version,
    }),
  );
  return {
    name: publishedPackageName,
    // The CLI workspace's description: the one sentence that says what Tack is, everywhere.
    description: readManifest("apps/cli").description,
    bin: { tack: "dist/main.js" },
    exports: { ".": { types: "./dist/script.d.ts", default: "./dist/script.js" } },
  };
};
