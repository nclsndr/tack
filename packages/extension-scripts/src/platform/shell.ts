import { StringDecoder } from "node:string_decoder";
import { spawn } from "node:child_process";
import { Data, Effect } from "effect";
import { executionLimits } from "@tackup/definitions";
import type { secretScrubber } from "./secrets.ts";

/** One command a script runs: an executable and its arguments, never a shell command line. */
export type ShellCommand = {
  readonly executable: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
};

/** A command that completed, whatever its exit code, with its output within the value limit. */
type ShellResult = {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly stdoutTruncated?: boolean;
  readonly stderrTruncated?: boolean;
};

/** A command that could not run to completion; a non-zero exit is a {@link ShellResult}. */
class ShellFailure extends Data.TaggedError("ShellFailure")<{
  readonly operation: "spawn" | "io" | "termination";
  readonly message: string;
}> {}

/** Runs the commands of one script, each owned by the Effect that runs it. */
export type ShellService = {
  readonly execute: (command: ShellCommand) => Effect.Effect<ShellResult, ShellFailure>;
};

/** Signals an independently owned command tree, tolerating an already exited group. */
export const signalCommandTree = (pid: number, signal: NodeJS.Signals): void => {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return;
    throw new ShellFailure({
      operation: "termination",
      message: "The command tree could not be terminated.",
    });
  }
};

type Scrubber = ReturnType<typeof secretScrubber>;

/** Decodes one output stream of a command into the text a run shows, its secret values replaced. */
const shownOutput = (scrubber: Scrubber) => {
  const decoder = new StringDecoder("utf8");
  const stream = scrubber.stream();
  return {
    push: (chunk: Buffer) => stream.push(decoder.write(chunk)),
    end: () => stream.push(decoder.end()) + stream.end(),
  };
};

/**
 * Creates captured non-interactive Shell calls owned by their individual Effect lifetimes. A call
 * returns what the command printed; `onOutput` gets that text scrubbed.
 */
export const makeLiveShell = (options: {
  readonly cwd: string;
  readonly environment: NodeJS.ProcessEnv;
  /** Replaces the run's secret values; built once for all its commands. */
  readonly scrubber: Scrubber;
  readonly onOutput: (content: string) => void;
  readonly onStart: (pid: number) => void;
  readonly onEnd: (pid: number) => void;
}): ShellService => ({
  execute: (command: ShellCommand) =>
    Effect.acquireUseRelease(
      Effect.try({
        try: () => {
          const child = spawn(command.executable, [...command.args], {
            cwd: command.cwd ?? options.cwd,
            env: { ...options.environment, ...command.env },
            detached: true,
            stdio: ["ignore", "pipe", "pipe"],
          });
          const pid = child.pid;
          if (pid !== undefined) options.onStart(pid);
          const shownStdout = shownOutput(options.scrubber);
          const shownStderr = shownOutput(options.scrubber);
          const show = (text: string) => {
            if (text.length > 0) options.onOutput(text);
          };
          let stdout = Buffer.alloc(0);
          let stderr = Buffer.alloc(0);
          let stdoutTruncated = false;
          let stderrTruncated = false;
          let closed = false;
          let failure: ShellFailure | undefined;
          const completion = new Promise<ShellResult>((resolve, reject) => {
            child.stdout.on("data", (chunk: Buffer) => {
              show(shownStdout.push(chunk));
              const remaining = executionLimits.valueBytes - stdout.length;
              if (chunk.length > remaining) stdoutTruncated = true;
              if (remaining > 0) stdout = Buffer.concat([stdout, chunk.subarray(0, remaining)]);
            });
            child.stderr.on("data", (chunk: Buffer) => {
              show(shownStderr.push(chunk));
              const remaining = executionLimits.valueBytes - stderr.length;
              if (chunk.length > remaining) stderrTruncated = true;
              if (remaining > 0) stderr = Buffer.concat([stderr, chunk.subarray(0, remaining)]);
            });
            // Coverage skip: the host must fail reading a live child's pipe, which cannot be provoked.
            /* v8 ignore start -- @preserve */
            const ioFailure = () => {
              failure = new ShellFailure({
                operation: "io",
                message: "The command streams could not be read.",
              });
              if (pid !== undefined) {
                try {
                  signalCommandTree(pid, "SIGKILL");
                } catch (error) {
                  if (error instanceof ShellFailure) failure = error;
                }
              }
            };
            /* v8 ignore stop -- @preserve */
            child.stdout.once("error", ioFailure);
            child.stderr.once("error", ioFailure);
            child.once("error", () => {
              failure = new ShellFailure({
                operation: "spawn",
                message: "The command could not be started.",
              });
            });
            child.once("close", (exitCode) => {
              closed = true;
              show(shownStdout.end());
              show(shownStderr.end());
              if (failure !== undefined) reject(failure);
              else if (exitCode === null)
                reject(
                  new ShellFailure({
                    operation: "termination",
                    message: "The command terminated without an exit status.",
                  }),
                );
              else
                resolve({
                  stdout: new StringDecoder("utf8").write(stdout),
                  stderr: new StringDecoder("utf8").write(stderr),
                  exitCode,
                  ...(stdoutTruncated === true ? { stdoutTruncated } : {}),
                  ...(stderrTruncated === true ? { stderrTruncated } : {}),
                });
            });
          });
          // Attach rejection handling immediately; interruption may win before the use phase awaits it.
          void completion.catch(() => undefined);
          return { completion, pid, closed: () => closed };
        },
        catch: () =>
          new ShellFailure({ operation: "spawn", message: "The command could not be started." }),
      }),
      (owned) =>
        Effect.tryPromise({
          try: () => owned.completion,
          catch: (error) =>
            error instanceof ShellFailure
              ? error
              : new ShellFailure({
                  operation: "io",
                  message: "The command streams could not be read.",
                }),
        }),
      (owned) =>
        Effect.tryPromise({
          try: async () => {
            if (owned.pid === undefined) {
              await owned.completion.catch(() => undefined);
              return;
            }
            const pid = owned.pid;
            if (owned.closed() === true) {
              signalCommandTree(pid, "SIGKILL");
              options.onEnd(pid);
              return;
            }
            signalCommandTree(pid, "SIGTERM");
            options.onOutput("Command interruption requested.\n");
            let escalationFailure: unknown;
            const escalation = setTimeout(() => {
              try {
                signalCommandTree(pid, "SIGKILL");
              } catch (error) {
                // Coverage skip: signalling this call's own process group fails only with ESRCH.
                /* v8 ignore next -- @preserve */
                escalationFailure = error;
              }
            }, 1000);
            try {
              await owned.completion.catch(() => undefined);
            } finally {
              clearTimeout(escalation);
              signalCommandTree(pid, "SIGKILL");
              options.onEnd(pid);
            }
            // Coverage skip: signalling this call's own process group fails only with ESRCH.
            /* v8 ignore next -- @preserve */
            if (escalationFailure !== undefined) throw escalationFailure;
          },
          // Coverage skip: signalling this call's own process group fails only with ESRCH.
          /* v8 ignore next -- @preserve */
          catch: () =>
            new ShellFailure({
              operation: "termination",
              message: "The command tree could not be terminated.",
            }),
        }),
    ),
});
