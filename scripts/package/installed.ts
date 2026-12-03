import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkout } from "../shared/checkout.ts";
import { type Lockfile, lockedVersion } from "./lockfile.ts";
import { shippedWorkspaces } from "./workspaces.ts";

/* What is installed in this checkout, compared with what `bun.lock` resolves. */

/** The fields of a package manifest the build reads. */
export type InstalledManifest = {
  readonly name?: string;
  readonly version?: string;
  readonly description?: string;
  readonly license?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
};

/** The manifest of a package, named by its folder in the checkout. */
export const readManifest = (folder: string): InstalledManifest => {
  const manifest: InstalledManifest = JSON.parse(
    readFileSync(join(checkout, folder, "package.json"), "utf8"),
  );
  return manifest;
};

/** The version of a dependency installed for one workspace. */
const installedVersion = (workspace: string, name: string): string => {
  const found = [join(workspace, "node_modules", name), join("node_modules", name)].find((folder) =>
    existsSync(join(checkout, folder, "package.json")),
  );
  if (found === undefined) throw new Error(`${name} is not installed for ${workspace}.`);
  return readManifest(found).version ?? "";
};

/** The version one workspace's dependency is installed at, which must be the one `bun.lock` pins. */
const pinnedVersion = (lockfile: Lockfile, workspace: string, name: string): string =>
  lockedVersion(
    lockfile,
    readManifest(workspace).name ?? workspace,
    name,
    installedVersion(workspace, name),
  );

/**
 * Fails when a shipped workspace's install differs from `bun.lock`: what the CLI inlines comes from
 * the install.
 */
export const requireLockedInstall = (lockfile: Lockfile): void =>
  shippedWorkspaces.forEach((workspace) =>
    Object.keys(readManifest(workspace).dependencies ?? {})
      .filter((name) => name.startsWith("@tackup/") === false)
      .forEach((name) => pinnedVersion(lockfile, workspace, name)),
  );

/**
 * Each npm package of `names`, pinned to the version `bun.lock` resolves for the first shipped
 * workspace that declares it, and installed at that version. A name no shipped workspace declares
 * fails the build: a bundle imports a package its workspace never asked for.
 */
export const pinnedDependencies = (
  lockfile: Lockfile,
  names: Iterable<string>,
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    [...new Set(names)].sort().map((name) => {
      const workspace = shippedWorkspaces.find(
        (candidate) => readManifest(candidate).dependencies?.[name] !== undefined,
      );
      if (workspace === undefined) throw new Error(`No shipped workspace declares ${name}.`);
      return [name, pinnedVersion(lockfile, workspace, name)] as const;
    }),
  );
