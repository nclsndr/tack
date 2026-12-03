import { spawnSync } from "node:child_process";
import { checkout } from "./checkout.ts";

/** How a command runs; by default in the checkout, with the caller's environment. */
export type RunOptions = {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
};

/** Runs a command and returns its stdout, failing with all it printed when it does not exit 0. */
export const run = (
  command: string,
  args: ReadonlyArray<string>,
  { cwd = checkout, env = process.env }: RunOptions = {},
): string => {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")} failed:\n${result.stdout}${result.stderr}${result.error?.message ?? ""}`,
    );
  return result.stdout.trim();
};

/** The lines a command prints, without the empty ones. */
export const runLines = (
  command: string,
  args: ReadonlyArray<string>,
  options?: RunOptions,
): ReadonlyArray<string> =>
  run(command, args, options)
    .split("\n")
    .filter((line) => line !== "");
