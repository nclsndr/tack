import { join } from "node:path";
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

/**
 * The options of a quiet run of `entrypoint` in `directory` that nothing cancels. The default
 * entrypoint does not exist: it serves runs that never load a script.
 */
export const quietRun = (directory: string, entrypoint = join(directory, "unused.ts")) => ({
  signal: new AbortController().signal,
  runId: crypto.randomUUID(),
  entrypoint,
  cwd: directory,
  input: {},
  stateDirectory: directory,
  quiet: true,
});

/** Whether any process of a command's own process group still runs. */
export const groupIsAlive = (pid: number) => {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Whether a killed group disappears. The worker's orphaned commands are reaped by the system's init
 * process, so a killed group can linger briefly as a zombie; this polls a bounded number of times.
 */
export const groupDisappears = async (pid: number) => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (groupIsAlive(pid) === false) return true;
    await new Promise((resolveWait) => setTimeout(resolveWait, 10));
  }
  return false;
};
