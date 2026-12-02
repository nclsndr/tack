import { Schema } from "effect";

/** How the running Tack was installed, which decides how it upgrades and how a payload installs. */
export const InstallKindSchema = Schema.Literals(["npm", "bun", "source"]);
export type InstallKind = typeof InstallKindSchema.Type;

/**
 * A global package manager whose install Tack cannot extend with a payload package beside it, as
 * the entry point's path shows it. npm and Bun are the supported ways to install Tack.
 */
export type UnsupportedManager = "pnpm" | "volta";

/** The command that installs `packages` globally with the package manager of a package install. */
export const globalInstall = (
  install: Exclude<InstallKind, "source">,
  packages: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  install === "npm"
    ? ["npm", "install", "--global", ...packages]
    : ["bun", "add", "--global", ...packages];

/**
 * What a run finds of a payload package: part of a checkout or a compiled release, installed beside
 * a package install at some version, or missing from it.
 */
export type PayloadPackage =
  | { readonly _tag: "included" }
  | { readonly _tag: "installed"; readonly version: string }
  | { readonly _tag: "missing" };
