import { packageIds, type PackageId } from "../package/packages.ts";
import { runtimeDependencies } from "../package/manifest.ts";

/*
 * What one lane of the package gate installs and proves: `docs` installs both packages, `core` the
 * CLI alone. Either installs what this checkout builds, or a version npm already serves.
 */

/** Which packages a lane installs. */
export type Lane = "docs" | "core";

/** What the gate was asked to do. */
export type GateRequest = {
  readonly runtime: "node" | "bun";
  /** The runtime's binary. */
  readonly binary: string;
  readonly lane: Lane;
  /** The version to install from npm, or `undefined` to build and pack this checkout. */
  readonly registryVersion: string | undefined;
};

const usage = "Usage: bun scripts/gate/package.command.ts <node|bun> <runtime binary> [core]";

/** Reads the gate's arguments and environment, refusing what no lane takes. */
export const readRequest = (
  args: ReadonlyArray<string>,
  environment: Readonly<Record<string, string | undefined>>,
): GateRequest => {
  const [runtime, binary, lane = "docs", ...rest] = args;
  if (
    (runtime !== "node" && runtime !== "bun") ||
    binary === undefined ||
    (lane !== "docs" && lane !== "core") ||
    rest.length > 0
  )
    throw new Error(usage);
  const registryVersion = environment["GATE_REGISTRY"];
  if (registryVersion === "") throw new Error("GATE_REGISTRY names no version.");
  return { runtime, binary, lane, registryVersion };
};

/** The packages a lane installs. */
export const laneIds = (lane: Lane): ReadonlyArray<PackageId> =>
  lane === "core" ? ["cli"] : packageIds;

/** The packages a lane installs from npm at one version. */
export const registrySpecs = (lane: Lane, version: string): ReadonlyArray<string> =>
  laneIds(lane).map((id) => `@tackup/${id}@${version}`);

/** What an installed CLI brought with it. */
export type InstalledCli = {
  readonly manifest: Readonly<Record<string, unknown>>;
  /** The names in the package's own folder. */
  readonly files: ReadonlyArray<string>;
  /** The names in the folder that holds the packages. */
  readonly siblings: ReadonlyArray<string>;
};

/**
 * Everything the CLI brings beyond itself: the CLI must install alone, and without docs must be the
 * only package there, whatever its manifest lists.
 */
export const broughtDependencies = (
  lane: Lane,
  { manifest, files, siblings }: InstalledCli,
): ReadonlyArray<string> => [
  ...runtimeDependencies(manifest),
  ...(lane === "core"
    ? siblings.filter((name) => name.startsWith(".") === false && name !== "@tackup")
    : []),
  ...files.filter((name) => name === "node_modules"),
];

/** Where the runtime gate reads its settings, for one lane. */
export const runtimeGateEnvironment = (
  { runtime, lane }: Pick<GateRequest, "runtime" | "lane">,
  root: string,
  tools: string,
  tsc: string,
): Readonly<Record<string, string>> => ({
  GATE_ROOT: root,
  GATE_PATH: `${tools}:/usr/bin:/bin`,
  GATE_RUNTIME: runtime,
  GATE_PACKAGE: "1",
  GATE_READER: lane === "core" ? "absent" : "installed",
  GATE_TSC: tsc,
});
