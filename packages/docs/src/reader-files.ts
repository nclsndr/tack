import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// A package build inlines the reader into bundles and names, relative to each bundle, the directory
// that holds the reader's own files, and the extension of its prebuilt process entry points.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_READER_DIR__: string | undefined;
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_READER_ENTRY_EXTENSION__: string | undefined;
// The CLI's package build names the payload package that ships the engine, installed beside it.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_READER_PACKAGE__: string | undefined;

/** Loads a package, as a CommonJS module does. */
export type LoadPackage = (name: string) => unknown;

/**
 * Loads the reader's npm dependencies: from here, or in the CLI's package, which has none, from the
 * payload package installed beside it. It is `undefined` when that package is not installed.
 */
export const readerPackageLoader = (): LoadPackage | undefined => {
  const own = createRequire(import.meta.url);
  // Coverage skip: only the CLI's package build, which the package gate runs, names the package.
  /* v8 ignore start -- @preserve */
  if (typeof __TACK_READER_PACKAGE__ === "string")
    try {
      return createRequire(own.resolve(`${__TACK_READER_PACKAGE__}/package.json`));
    } catch {
      return undefined;
    }
  /* v8 ignore stop -- @preserve */
  return own;
};

/** The reader's directory: beside the package's bundle, or beside its sources in any other run. */
const base = () =>
  typeof __TACK_READER_DIR__ === "string"
    ? new URL(__TACK_READER_DIR__, import.meta.url)
    : import.meta.resolve("@tackup/docs");

/** One file the reader ships for Rspack to compile at serve time: a module, stylesheet or source. */
export const readerFile = (name: string): string => fileURLToPath(new URL(name, base()));

/**
 * A reader process entry point: TypeScript in a source run, prebuilt JavaScript in a package, or the
 * one the payload package exports when a CLI bundle names that package.
 */
export const readerEntry = (stem: "engine" | "watcher"): string => {
  // Coverage skip: only the CLI's package build, which the package gate runs, names the package.
  /* v8 ignore start -- @preserve */
  if (typeof __TACK_READER_PACKAGE__ === "string")
    return fileURLToPath(import.meta.resolve(`${__TACK_READER_PACKAGE__}/${stem}`));
  /* v8 ignore stop -- @preserve */
  return readerFile(
    `${stem}${typeof __TACK_READER_ENTRY_EXTENSION__ === "string" ? __TACK_READER_ENTRY_EXTENSION__ : ".ts"}`,
  );
};
