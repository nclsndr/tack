import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The `packages` table of a `bun.lock`: each entry starts with its `name@version` resolution. */
export type Lockfile = {
  readonly packages: Readonly<Record<string, readonly [string, ...ReadonlyArray<unknown>]>>;
};

/**
 * The version `bun.lock` pins for one dependency of a workspace: the workspace's own entry
 * (`<workspace>/<dependency>`) when it has one, else the hoisted entry. A build pins this version, so
 * it refuses an install that differs from it: a stale `node_modules` never ships.
 */
export const lockedVersion = (
  lockfile: Lockfile,
  workspace: string,
  dependency: string,
  installed: string,
): string => {
  const [resolution] = lockfile.packages[`${workspace}/${dependency}`] ??
    lockfile.packages[dependency] ?? [undefined];
  const prefix = `${dependency}@`;
  if (resolution === undefined || resolution.startsWith(prefix) === false)
    throw new Error(`bun.lock resolves no ${dependency} for ${workspace}. Run bun install.`);
  const locked = resolution.slice(prefix.length);
  if (installed !== locked)
    throw new Error(
      `${dependency} ${installed} is installed for ${workspace}, but bun.lock pins ${locked}. Run bun install --frozen-lockfile.`,
    );
  return locked;
};

/** The lockfile of a checkout. */
export const readLockfile = (root: string): Lockfile => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `bun.lock` is Bun's own JSONC format; `lockedVersion` checks each entry it reads.
  return Bun.JSONC.parse(readFileSync(join(root, "bun.lock"), "utf8")) as Lockfile;
};

/** Every `name@version` the lockfile resolves. */
export const lockedResolutions = (lockfile: Lockfile): ReadonlySet<string> =>
  new Set(Object.values(lockfile.packages).map(([resolution]) => resolution));
