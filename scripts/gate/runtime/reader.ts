import { spawn } from "node:child_process";
import { record } from "../../shared/json.ts";
import type { RuntimeGateSettings } from "./settings.ts";
import type { GateWorld } from "./world.ts";

/** Serves the docs on a free port, fetches the index page, then stops the reader it started. */
export const readerServesPage = (
  { command: [executable, ...prefix] }: RuntimeGateSettings,
  { hostile, environment }: GateWorld,
) =>
  new Promise<unknown>((resolve, reject) => {
    const started = performance.now();
    const child = spawn(
      executable,
      [...prefix, "--json", "docs", "serve", "--project", "gate", "--no-open", "--port", "0"],
      { cwd: hostile, env: environment, stdio: ["ignore", "pipe", "pipe"], detached: true },
    );
    let output = "";
    let errors = "";
    let finished = false;
    const finish = (error: Error | undefined, value?: unknown) => {
      if (finished === true) return;
      finished = true;
      clearTimeout(timer);
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
      } catch {
        // The reader already exited.
      }
      if (error === undefined) resolve(value);
      else reject(error);
    };
    const timer = setTimeout(
      () => finish(new Error(`The reader did not start in time: ${output}${errors.slice(-3000)}`)),
      120_000,
    );
    child.stderr.on("data", (chunk: Buffer) => {
      errors += chunk.toString();
    });
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes("\n") === false) return;
      void (async () => {
        try {
          const session: unknown = JSON.parse(output.trim().split("\n")[0] ?? "");
          const url = record(record(session)["result"])["url"];
          if (typeof url !== "string") throw new Error(`No reader session: ${output}`);
          const response = await fetch(url);
          if (response.status !== 200) throw new Error(`The reader returned ${response.status}.`);
          finish(undefined, { readyMs: Math.round(performance.now() - started) });
        } catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
      })();
    });
    child.on("exit", (code) =>
      finish(new Error(`The reader exited with ${code}: ${output}${errors.slice(-3000)}`)),
    );
  });
