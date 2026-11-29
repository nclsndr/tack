import { Schema } from "effect";

/** How the running Tack was installed, which decides how it upgrades and how its docs reader installs. */
export const InstallKindSchema = Schema.Literals(["npm", "bun", "source"]);
export type InstallKind = typeof InstallKindSchema.Type;

/**
 * The package that holds the docs reader engine. Only `tack docs serve` needs it, so it installs
 * apart from Tack, with the package manager that installed Tack and at Tack's own version.
 */
export const docsPackageName = "@tackup/docs";

/** The command that installs `packages` globally with the package manager of a package install. */
export const globalInstall = (
  install: Exclude<InstallKind, "source">,
  packages: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  install === "npm"
    ? ["npm", "install", "--global", ...packages]
    : ["bun", "add", "--global", ...packages];
