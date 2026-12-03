import { executionPlatformLayer } from "@tackup/extension-scripts/platform";
import { interruptSignals } from "../platform/process/main-runtime.ts";
import { cliEntryPoint, workerCommand } from "../release.ts";

/** The scripts extension's execution adapters, told how this Tack starts a worker. */
export const ExecutionPlatformLive = executionPlatformLayer({
  entryPoint: cliEntryPoint,
  workerArgument: workerCommand,
  interruptSignals,
});
