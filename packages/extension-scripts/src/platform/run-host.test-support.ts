import { fileURLToPath } from "node:url";
import type { RunHost } from "./run-host.ts";
import { superviseWorker } from "./supervisor.ts";

/** A source run of Tack whose entry point is the worker itself. */
export const testHost: RunHost = {
  entryPoint: fileURLToPath(new URL("./worker.ts", import.meta.url)),
  workerArgument: "worker",
  interruptSignals: ["SIGINT", "SIGTERM", "SIGHUP"],
};

/** {@link superviseWorker} under {@link testHost}, whose script's source is its `cwd` by default. */
export const superviseInTest = (
  options: Omit<Parameters<typeof superviseWorker>[0], "host" | "sourcePath"> & {
    readonly sourcePath?: string;
  },
) => superviseWorker({ sourcePath: options.cwd, ...options, host: testHost });
