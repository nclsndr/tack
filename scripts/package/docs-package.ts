import { cpSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { publishedPackageName } from "../../packages/definitions/src/shared/published-name.ts";
import { checkout } from "../shared/checkout.ts";
import { bundleOptions, externalPackages } from "./bundling.ts";
import { pinnedDependencies, readManifest } from "./installed.ts";
import type { Lockfile } from "./lockfile.ts";
import { isShippedFile } from "./workspaces.ts";

/** What the docs payload inlines: its own Effect, so the package never installs `effect`. */
const inlined = ["effect"];

/**
 * Builds `@tackup/docs` into a folder, the docs extension's payload that only `tack docs serve`
 * starts; the package manager installs it beside the CLI, which resolves it as a sibling:
 * - `dist/engine.js` and `dist/watcher.js`, the reader's process entry points, prebuilt because Node
 *   refuses to strip types under `node_modules`, with Effect and `@tackup/definitions` inlined so the
 *   package never installs Effect;
 * - `dist/`, the reader files Rspack compiles at serve time;
 * - the reader's npm dependencies, Rspress and Rspack among them, pinned to `bun.lock`.
 *
 * @returns The package's own manifest fields.
 */
export const buildDocsPackage = async (
  folder: string,
  lockfile: Lockfile,
): Promise<Readonly<Record<string, unknown>>> => {
  const dist = join(folder, "dist");
  const { name, dependencies = {} } = readManifest("packages/docs");
  await build({
    ...bundleOptions,
    plugins: [externalPackages(inlined)],
    entryPoints: ["engine", "watcher"].map((stem) =>
      join(checkout, `packages/docs/src/${stem}.ts`),
    ),
    outdir: dist,
    define: {
      __TACK_READER_DIR__: JSON.stringify("./"),
      __TACK_READER_ENTRY_EXTENSION__: JSON.stringify(".js"),
      __TACK_READER_EFFECT__: JSON.stringify("./vendor/effect.js"),
    },
  });
  // Rspack compiles the reader's runtime, components and styles from these sources at serve time.
  // The live reader's engine sits one folder down: its reader files are one folder up.
  await build({
    ...bundleOptions,
    plugins: [externalPackages(inlined)],
    entryPoints: [join(checkout, "packages/docs/src/live/engine.ts")],
    outdir: join(dist, "live"),
    define: {
      __TACK_READER_DIR__: JSON.stringify("../"),
      __TACK_READER_ENTRY_EXTENSION__: JSON.stringify(".js"),
      __TACK_READER_EFFECT__: JSON.stringify("./vendor/effect.js"),
    },
  });
  cpSync(join(checkout, "packages/docs/src"), dist, { recursive: true, filter: isShippedFile });
  // The pages import `effect`; they take this browser build of it, which the engine aliases.
  await build({
    ...bundleOptions,
    platform: "browser",
    target: "es2022",
    minify: true,
    stdin: { contents: 'export * from "effect";', resolveDir: join(checkout, "packages/docs") },
    outfile: join(dist, "vendor/effect.js"),
  });
  return {
    name,
    description: `The docs reader that tack docs serve starts. Install it beside ${publishedPackageName}, at the same version.`,
    exports: {
      "./package.json": "./package.json",
      "./engine": "./dist/engine.js",
      "./live/engine": "./dist/live/engine.js",
      "./watcher": "./dist/watcher.js",
    },
    // The reader's npm dependencies but those the payload inlines: what its files import.
    dependencies: pinnedDependencies(
      lockfile,
      Object.keys(dependencies).filter(
        (dependency) =>
          dependency.startsWith("@tackup/") === false && inlined.includes(dependency) === false,
      ),
    ),
  };
};
