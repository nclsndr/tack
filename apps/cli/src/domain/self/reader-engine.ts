import { argvLine } from "../hints/next-commands.ts";
import { docsPackageName, globalInstall, type InstallKind } from "./packages.ts";

/**
 * What a run finds of the docs reader engine that `tack docs serve` starts: part of a checkout or a
 * compiled release, installed beside a package at some version, or missing from it.
 */
export type ReaderEngine =
  | { readonly _tag: "included" }
  | { readonly _tag: "installed"; readonly version: string }
  | { readonly _tag: "missing" };

/** Why `tack docs serve` cannot start the engine a run found, and the command that fixes it, as argv. */
export type ReaderEngineRefusal = {
  readonly kind: "not-installed" | "version-mismatch";
  readonly message: string;
  readonly command: ReadonlyArray<string>;
};

/** The command that installs the engine at `version`; a checkout installs it with its workspace. */
const docsInstallCommand = (install: InstallKind, version: string): ReadonlyArray<string> =>
  install === "source"
    ? ["bun", "install"]
    : globalInstall(install, [`${docsPackageName}@${version}`]);

/**
 * Refuses an engine that is missing or at another version than Tack's own, naming the command that
 * installs the matching one; `undefined` when the reader can start.
 */
export const readerEngineRefusal = (
  engine: ReaderEngine,
  install: InstallKind,
  version: string,
): ReaderEngineRefusal | undefined => {
  if (engine._tag === "included" || (engine._tag === "installed" && engine.version === version))
    return undefined;
  const command = docsInstallCommand(install, version);
  const fix = `run ${argvLine(command)}, then tack docs serve again.`;
  return engine._tag === "missing"
    ? {
        kind: "not-installed",
        command,
        message: `tack docs serve needs the docs reader, which installs apart from Tack: ${fix}`,
      }
    : {
        kind: "version-mismatch",
        command,
        message: `The docs reader is ${docsPackageName} ${engine.version}, but Tack is ${version}: ${fix}`,
      };
};
