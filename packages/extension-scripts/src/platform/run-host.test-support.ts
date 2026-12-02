import { fileURLToPath } from "node:url";
import type { RunHost } from "./run-host.ts";
import { superviseWorker } from "./supervisor.ts";

/** A source run of Tack whose entry point is the worker itself. */
export const testHost: RunHost = {
  compiled: false,
  sidecar: "/release/worker.js",
  entryPoint: fileURLToPath(new URL("./worker.ts", import.meta.url)),
  workerArgument: "worker",
  interruptSignals: ["SIGINT", "SIGTERM", "SIGHUP"],
};

/** {@link superviseWorker} under {@link testHost}. */
export const superviseInTest = (options: Omit<Parameters<typeof superviseWorker>[0], "host">) =>
  superviseWorker({ ...options, host: testHost });
