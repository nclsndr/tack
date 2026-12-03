import { spawnSync } from "node:child_process";

/*
 * The rules of the package build: the commit it stamps, the files it leaves behind and the
 * workspaces whose dependencies it ships.
 */

/** The workspaces whose code ships. The package pins their npm dependencies in this order. */
export const shippedWorkspaces = [
  "apps/cli",
  "packages/reader",
  "packages/core",
  "packages/definitions",
  "packages/extension-docs",
  "packages/extension-scripts",
] as const;

/** Whether a copied file ships: tests, and the test helpers beside production source, stay behind. */
export const isShippedFile = (path: string): boolean =>
  /\.test\.[cm]?[jt]sx?$|\.test-support\.[cm]?[jt]sx?$/.test(path) === false;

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

/** The manifest fields that make a package manager install something beside a package. */
const installedFields = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundleDependencies",
  "bundledDependencies",
] as const;

/** Every package an install of this manifest brings, in field order; none when it stands alone. */
export const runtimeDependencies = (
  manifest: Readonly<Record<string, unknown>>,
): ReadonlyArray<string> =>
  installedFields.flatMap((field): ReadonlyArray<string> => {
    const listed = manifest[field];
    if (Array.isArray(listed)) return listed.map(String);
    return typeof listed === "object" && listed !== null ? Object.keys(listed) : [];
  });

/** The part of an esbuild metafile that says which modules each output file holds. */
type BundledOutputs = {
  readonly outputs: Readonly<
    Record<
      string,
      { readonly inputs: Readonly<Record<string, { readonly bytesInOutput: number }>> }
    >
  >;
};

/** Each npm module the builds keep: its package's directory, its path and the output that holds it. */
const npmModules = (builds: ReadonlyArray<BundledOutputs>) =>
  builds.flatMap(({ outputs }) =>
    Object.entries(outputs).flatMap(([output, { inputs }]) =>
      Object.entries(inputs).flatMap(([input, { bytesInOutput }]) => {
        const directory = /^.*node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(input)?.[0];
        return directory === undefined || bytesInOutput === 0 ? [] : [{ directory, input, output }];
      }),
    ),
  );

/** The directory of every npm package the builds inline, sorted. */
export const inlinedPackages = (builds: ReadonlyArray<BundledOutputs>): ReadonlyArray<string> =>
  [...new Set(npmModules(builds).map(({ directory }) => directory))].sort();

/**
 * Why a process that loads these builds' outputs could run more than one Effect: two copies of the
 * package are inlined, or two output files hold the same module. Builds without Effect prove
 * nothing, so they are a fault too.
 */
export const effectFaults = (builds: ReadonlyArray<BundledOutputs>): ReadonlyArray<string> => {
  const modules = npmModules(builds).filter(({ directory }) =>
    directory.endsWith("node_modules/effect"),
  );
  const [first, second] = [...new Set(modules.map(({ directory }) => directory))].sort();
  if (first === undefined) return ["No build inlines effect."];
  if (second !== undefined) return [`Two copies of effect are inlined: ${first} and ${second}.`];
  const outputsOf = Map.groupBy(modules, ({ input }) => input);
  return [...outputsOf].flatMap(([input, held]) =>
    held.length === 1 ? [] : [`${input} is in ${held.map(({ output }) => output).join(" and ")}.`],
  );
};

/**
 * Which shipped files still hold a switch that only tests set: a published package ignores them, so
 * its build drops their names. No name at all proves nothing, so it is a fault too.
 */
export const testSwitchFaults = (
  files: Readonly<Record<string, string>>,
  names: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  names.length === 0
    ? ["No test switch is named, so nothing is checked."]
    : Object.entries(files).flatMap(([file, text]) =>
        names.flatMap((name) =>
          text.includes(name) ? [`${file} holds ${name}, a switch only tests set.`] : [],
        ),
      );

/**
 * The commit a build stamps: `TACK_BUILD_COMMIT` when set, otherwise the checkout's `HEAD`
 * abbreviated to 12 characters. Anything but a 7 to 40 character hexadecimal hash fails the
 * build, so a checkout without Git history or a mistyped override never ships an empty stamp.
 */
export const buildCommit = (
  checkout: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string => {
  const commit = environment["TACK_BUILD_COMMIT"] ?? headCommit(checkout);
  if (commit === undefined || /^[0-9a-f]{7,40}$/.test(commit) === false)
    throw new Error("Set TACK_BUILD_COMMIT to the exported commit's 7–40 character hash.");
  return commit;
};

const headCommit = (checkout: string) => {
  const git = spawnSync("git", ["-C", checkout, "rev-parse", "--short=12", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return git.status === 0 ? git.stdout.trim() : undefined;
};
