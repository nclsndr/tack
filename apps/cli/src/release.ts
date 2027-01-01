import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ExtensionId,
  extensionIds,
  extensionManifests,
  type ExtensionManifest,
} from "@tackup/definitions";
import type { InstallKind, PayloadPackage, UnsupportedManager } from "./domain/self/packages.ts";
import { operatorHome } from "./domain/setup/operator-home.ts";
import { currentVersionReport } from "./version.ts";

/**
 * The install kind of a run; a package in Bun's global folder was installed with `bun add -g`. Any
 * other run is from a checkout.
 */
export const installKindOf = (run: {
  readonly packageRun: boolean;
  readonly entryPoint: string;
}): InstallKind =>
  run.packageRun ? (run.entryPoint.includes("/.bun/install/global/") ? "bun" : "npm") : "source";

/**
 * The global package manager of a package run that Tack cannot extend with a payload package beside
 * it, as its entry point's path shows it: pnpm's or Volta's global folder.
 */
export const unsupportedManagerOf = (run: {
  readonly packageRun: boolean;
  readonly entryPoint: string;
}): UnsupportedManager | undefined => {
  if (run.packageRun === false) return undefined;
  // pnpm's virtual store, or its global folder or store below its own home. A folder that is only
  // named `pnpm` is not one of them.
  if (/[\\/](?:\.pnpm|pnpm-global|pnpm[\\/](?:global|store))[\\/]/.test(run.entryPoint))
    return "pnpm";
  // Volta's image of a global package: below `~/.volta`, `AppData\\Local\\Volta` or `VOLTA_HOME`.
  return /[\\/]tools[\\/]image[\\/]packages[\\/]/.test(run.entryPoint) ? "volta" : undefined;
};

/**
 * What a run finds of a payload package: a checkout includes every payload; a package run finds it
 * installed beside it at some version, or missing. `installedVersion` reads an installed package's
 * version, or `undefined` when it is not installed.
 */
export const payloadPackageOf = (
  packageRun: boolean,
  packageName: string,
  installedVersion: (packageName: string) => string | undefined,
): PayloadPackage => {
  if (packageRun === false) return { _tag: "included" };
  const version = installedVersion(packageName);
  return version === undefined ? { _tag: "missing" } : { _tag: "installed", version };
};

/** Where a run reads its built-ins: the core's folder, and each extension's. */
export type BuiltInFolders = {
  readonly core: string;
  readonly extension: (id: ExtensionId) => string;
};

/** A folder that holds the core's built-ins, with each extension's under `extensions/`. */
const builtInFoldersAt = (core: string): BuiltInFolders => ({
  core,
  extension: (id) => join(core, "extensions", id),
});

/**
 * The built-ins a run ships: the core's beside this module, and each extension's in one folder with
 * them in a built bundle, or in the extension's own package in a checkout.
 */
export const shippedBuiltIns = (moduleUrl: string): BuiltInFolders => {
  const shipped = builtInFoldersAt(fileURLToPath(new URL("./builtins", moduleUrl)));
  return moduleUrl.endsWith("/release.ts")
    ? {
        ...shipped,
        extension: (id) =>
          fileURLToPath(new URL(`../../../packages/extension-${id}/builtin`, moduleUrl)),
      }
    : shipped;
};

/** The hidden first argument that turns the CLI entry point into the script worker. */
export const workerCommand = "__tack-worker";

/**
 * The module that starts this Tack: `main.ts` beside this file in a source run. A split bundle may
 * place this module in a chunk, so its build names the entry point relative to it (`bundleEntry`);
 * a bundle without that name inlines this module, so its own URL is already the entry point.
 */
export const entryPointOf = (moduleUrl: string, bundleEntry: string | undefined): string =>
  fileURLToPath(
    moduleUrl.endsWith("/release.ts")
      ? new URL("./main.ts", moduleUrl)
      : bundleEntry === undefined
        ? moduleUrl
        : new URL(bundleEntry, moduleUrl),
  );

/**
 * Where a run keeps one copy of its built-ins per version: the folder `TACK_BUILTINS_DIR` names,
 * else `~/.tack/builtins` for an npm package. A source run without the setting keeps none and reads
 * its checkout. `--state-dir` and `TACK_STATE_DIR` never move it, so states share the copies.
 */
export const builtInsRoot = (
  environment: Readonly<Record<string, string | undefined>>,
  inPackage: boolean,
): string | undefined => {
  const configured = environment["TACK_BUILTINS_DIR"];
  if (configured !== undefined && configured !== "") return resolve(configured);
  const home = operatorHome(environment);
  return inPackage && home !== undefined ? join(home, ".tack/builtins") : undefined;
};

const completeMarker = ".tack-complete";

/**
 * Copies the shipped built-ins into `<root>/<version>` once, so harness links never point into a
 * package manager's cache that may be cleared. The copy is staged, marked complete, then renamed into
 * place; a copy without the marker is an interrupted one and is replaced. A complete copy is read as
 * it is, so an edit of it stays. Throws when the copy cannot be made, and leaves no staged one.
 */
export const materializeBuiltIns = (
  shipped: BuiltInFolders,
  root: string,
  version: string,
): string => {
  const target = join(root, version);
  if (existsSync(join(target, completeMarker)) === true) return target;
  const staging = `${target}.staging-${process.pid}`;
  mkdirSync(root, { recursive: true });
  rmSync(staging, { recursive: true, force: true });
  try {
    cpSync(shipped.core, staging, { recursive: true });
    for (const id of extensionIds)
      cpSync(shipped.extension(id), builtInFoldersAt(staging).extension(id), { recursive: true });
    writeFileSync(join(staging, completeMarker), "");
    // Another first run may have completed the copy meanwhile; only an interrupted copy is replaced.
    if (existsSync(join(target, completeMarker)) === false)
      rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    // Coverage skip: only a concurrent first run of the same version loses the rename to a complete copy.
    /* v8 ignore else -- @preserve */
    if (existsSync(join(target, completeMarker)) === false) throw error;
  }
  return target;
};

/** The name of each entry in a folder, or none when it is absent. Throws when it cannot be read. */
const entriesOf = (folder: string): ReadonlyArray<string> =>
  statSync(folder, { throwIfNoEntry: false }) === undefined ? [] : readdirSync(folder);

/** The real path of `path`, whose last parts need not exist. */
const realPathOf = (path: string): string =>
  existsSync(path) ? realpathSync(path) : join(realPathOf(dirname(path)), basename(path));

/**
 * Where a symbolic link leads: the path it names, and its real path; none for any other entry.
 * Throws when the entry cannot be read.
 */
const linkTargets = (path: string): ReadonlyArray<string> => {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() !== true) return [];
  const named = resolve(realpathSync(dirname(path)), readlinkSync(path));
  return [named, realPathOf(named)];
};

/**
 * The built-ins versions under `root` that a symbolic link in one of `folders` points into, such as
 * the harnesses' skill folders of the user home and every registered project root. A link counts
 * whether it names the root by its real path or through another link. An absent folder holds none;
 * one that cannot be read throws, because a version it links would look unused and be pruned.
 */
export const linkedBuiltIns = (
  root: string,
  folders: ReadonlyArray<string>,
): ReadonlySet<string> => {
  const roots = [root, realPathOf(root)];
  return new Set(
    folders.flatMap((folder) =>
      entriesOf(folder)
        .flatMap((name) => linkTargets(join(folder, name)))
        .flatMap((target) => roots.map((from) => relative(from, target)))
        .flatMap((inside) =>
          inside === "" || inside.startsWith("..") || isAbsolute(inside)
            ? []
            : inside.split(sep).slice(0, 1),
        ),
    ),
  );
};

/**
 * Removes the complete built-ins copies under `root` that nothing needs: not the running version,
 * not the newest other copy (another state may still run it), and not one a link points into.
 * States share the root, so a version only another state's links use survives as the newest one
 * until that state syncs. Returns the removed versions.
 */
export const pruneBuiltIns = (
  root: string,
  running: string,
  linked: ReadonlySet<string>,
): ReadonlyArray<string> => {
  const [_previous, ...older] = entriesOf(root)
    .filter((name) => name !== running && existsSync(join(root, name, completeMarker)))
    .map((name) => ({ name, at: statSync(join(root, name, completeMarker)).mtimeMs }))
    .toSorted((left, right) => right.at - left.at);
  const removed = older.map(({ name }) => name).filter((name) => linked.has(name) === false);
  for (const name of removed) rmSync(join(root, name), { recursive: true, force: true });
  return removed;
};

// An npm package build injects its published name; a source run has none.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_PACKAGE__: string | undefined;
// A split package build names its entry point relative to the chunk that holds this module.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_ENTRY_POINT__: string | undefined;
// Coverage skip: only a split package build, which the package gate runs, names its entry point.
/* v8 ignore next -- @preserve */
const bundleEntry = typeof __TACK_ENTRY_POINT__ === "string" ? __TACK_ENTRY_POINT__ : undefined;

/** Whether this process runs from an installed npm package rather than a checkout. */
const packageRun = typeof __TACK_PACKAGE__ === "string";

/**
 * The version of a package Node resolution finds from this module, as a global package manager
 * installs a sibling of Tack; `undefined` when none resolves or its manifest has no version.
 */
// Coverage skip: only a package run, which the package gate runs, looks for a sibling package.
/* v8 ignore start -- @preserve */
const siblingVersion = (packageName: string): string | undefined => {
  try {
    const manifest: unknown = JSON.parse(
      readFileSync(fileURLToPath(import.meta.resolve(`${packageName}/package.json`)), "utf8"),
    );
    return typeof manifest === "object" &&
      manifest !== null &&
      "version" in manifest &&
      typeof manifest.version === "string"
      ? manifest.version
      : undefined;
  } catch {
    return undefined;
  }
};
/* v8 ignore stop -- @preserve */

/** What this run finds of a payload package, read again on each call. */
export const payloadPackage = (packageName: string): PayloadPackage =>
  payloadPackageOf(packageRun, packageName, siblingVersion);

/** How the running Tack was installed. */
export const installKind = (): InstallKind =>
  installKindOf({ packageRun, entryPoint: entryPointOf(import.meta.url, bundleEntry) });

/** The global package manager of this run when Tack cannot extend its install. */
export const unsupportedManager = (): UnsupportedManager | undefined =>
  unsupportedManagerOf({ packageRun, entryPoint: entryPointOf(import.meta.url, bundleEntry) });

/** Where this run keeps its built-in copies; `undefined` when it reads the files it ships. */
export const builtInCopies = builtInsRoot(process.env, packageRun);

/** Where a run reads its built-ins: the version's copy under `root`, else the files it ships. */
export const locateBuiltIns = (
  shipped: BuiltInFolders,
  root: string | undefined,
  version: string,
): BuiltInFolders =>
  root === undefined ? shipped : builtInFoldersAt(materializeBuiltIns(shipped, root, version));

/**
 * The stable identity and location of each built-in source: the core's first, then each extension's
 * by its manifest. The first call of a version copies them into `copies` when the run keeps copies,
 * and throws when it cannot. A run that never asks, such as a script worker or `--version`, copies
 * nothing.
 */
export const builtInSources = (copies = builtInCopies) => {
  const folders = locateBuiltIns(
    shippedBuiltIns(import.meta.url),
    copies,
    currentVersionReport().stamp,
  );
  return [
    { id: "98a032d9-b6da-4f82-89ed-782fcd821af6", canonicalPath: folders.core },
    ...Object.values(extensionManifests).map((manifest: ExtensionManifest) => ({
      id: manifest.builtinSourceId,
      canonicalPath: folders.extension(manifest.id),
    })),
  ] as const;
};

/** The entry point a worker re-runs. */
export const cliEntryPoint = entryPointOf(import.meta.url, bundleEntry);
