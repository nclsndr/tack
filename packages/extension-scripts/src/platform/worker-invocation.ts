import type { RunHost } from "./run-host.ts";

/** The JavaScript runtime that runs Tack, as far as starting a worker is concerned. */
export type WorkerRuntime = "bun" | "node";

/** The runtime of this process. */
export const currentRuntime = (): WorkerRuntime =>
  process.versions.bun !== undefined ? "bun" : "node";

/**
 * Runtime flags for the worker. Bun would otherwise load the `.env` of the caller's directory. Node
 * needs none: the worker's load hook compiles scripts' TypeScript itself on every supported version.
 */
const runtimeFlags = {
  bun: ["--no-env-file"],
  node: [],
} as const satisfies Record<WorkerRuntime, ReadonlyArray<string>>;

/**
 * The arguments the supervisor starts a worker with, behind `process.execPath`: Tack's own entry
 * point and the hidden worker argument, so nothing ships beside it. A caller may name a worker file
 * instead, which tests use for fakes.
 */
export const workerInvocation = (
  options: Omit<RunHost, "interruptSignals"> & {
    readonly runtime: WorkerRuntime;
    readonly workerPath?: string;
  },
): ReadonlyArray<string> => [
  ...runtimeFlags[options.runtime],
  ...(options.workerPath === undefined
    ? [options.entryPoint, options.workerArgument]
    : [options.workerPath]),
];
