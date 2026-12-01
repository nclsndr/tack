import { expect } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** What one external process printed and how it exited. */
export type ProcessResult = {
  readonly exitCode: ChildProcessSpawner.ExitCode;
  readonly stderr: string;
  readonly stdout: string;
};

/** Runs one external command through Effect's child-process capability. */
export const runProcess = Effect.fnUntraced(function* (
  executable: string,
  arguments_: ReadonlyArray<string>,
  options: {
    readonly cwd: string;
    readonly environment?: Readonly<Record<string, string | undefined>>;
  },
) {
  const process = yield* ChildProcess.make(executable, arguments_, {
    cwd: options.cwd,
    ...(options.environment === undefined ? {} : { env: options.environment }),
    extendEnv: true,
  });
  return yield* Effect.all(
    {
      exitCode: process.exitCode,
      stderr: process.stderr.pipe(Stream.decodeText, Stream.mkString),
      stdout: process.stdout.pipe(Stream.decodeText, Stream.mkString),
    },
    { concurrency: "unbounded" },
  );
});

/** Asserts that an external process exited 0, showing its stderr when it did not. */
export const expectProcessSuccess = (result: {
  readonly exitCode: number;
  readonly stderr?: string;
}) => {
  expect(result.exitCode, result.stderr).toBe(ChildProcessSpawner.ExitCode(0));
};
