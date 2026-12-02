import type { ExtensionManifest } from "@tackup/definitions";
import { argvLine } from "../hints/next-commands.ts";
import {
  globalInstall,
  type InstallKind,
  type PayloadPackage,
  type UnsupportedManager,
} from "../self/packages.ts";

/** What enabling an extension needs to know about the running Tack. */
export type ExtensionInstallFacts = {
  readonly install: InstallKind;
  readonly unsupportedManager: UnsupportedManager | undefined;
  /** What this run finds of the extension's payload package; absent when it needs none. */
  readonly payload: PayloadPackage | undefined;
  /** Tack's own plain version, which a payload package must match. */
  readonly version: string;
};

/** Why `tack extension enable` refuses, with the command that fixes it when one exists, as argv. */
export type ExtensionInstallRefusal = {
  readonly code:
    | "extension-install-unsupported"
    | "extension-package-missing"
    | "extension-package-version-mismatch";
  readonly message: string;
  readonly command?: ReadonlyArray<string>;
};

/** The command that installs a payload package at Tack's version; a checkout installs its workspace. */
const payloadInstall = (install: InstallKind, packageName: string, version: string) =>
  install === "source" ? ["bun", "install"] : globalInstall(install, [`${packageName}@${version}`]);

/**
 * Refuses to enable an extension whose payload package this install cannot reach: a pnpm or Volta
 * global install, a package that is missing, or one at another version than Tack. `undefined` when
 * enabling is only the switch: the extension needs no payload, or this run includes or has it.
 * `retry` is the command the message says to run once the package is installed.
 */
export const extensionInstallRefusal = (
  manifest: ExtensionManifest,
  facts: ExtensionInstallFacts,
  retry = `tack extension enable ${manifest.id}`,
): ExtensionInstallRefusal | undefined => {
  const packageName = manifest.payloadPackage;
  if (packageName === undefined || facts.payload === undefined) return undefined;
  if (facts.payload._tag === "included") return undefined;
  if (facts.unsupportedManager !== undefined)
    return {
      code: "extension-install-unsupported",
      message: `The ${manifest.id} extension needs ${packageName} beside Tack, which a ${facts.unsupportedManager} global install cannot hold. Install Tack with npm or Bun, then run ${retry} again.`,
    };
  if (facts.payload._tag === "installed" && facts.payload.version === facts.version)
    return undefined;
  const command = payloadInstall(facts.install, packageName, facts.version);
  const fix = `run ${argvLine(command)}, then ${retry} again.`;
  return facts.payload._tag === "missing"
    ? {
        code: "extension-package-missing",
        command,
        message: `The ${manifest.id} extension needs ${packageName}, which installs apart from Tack: ${fix}`,
      }
    : {
        code: "extension-package-version-mismatch",
        command,
        message: `${packageName} is ${facts.payload.version}, but Tack is ${facts.version}: ${fix}`,
      };
};
