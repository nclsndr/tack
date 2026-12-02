import { executionPlatformLayer } from "@tackup/extension-scripts/platform";
import { interruptSignals } from "../platform/process/main-runtime.ts";
import { cliEntryPoint, compiledRelease, releaseSidecar, workerCommand } from "../release.ts";

/** The scripts extension's execution adapters, told how this Tack starts a worker. */
export const ExecutionPlatformLive = executionPlatformLayer({
  compiled: compiledRelease,
  sidecar: releaseSidecar("worker.js"),
  entryPoint: cliEntryPoint,
  workerArgument: workerCommand,
  interruptSignals,
});
