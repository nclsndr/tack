import { expect } from "@effect/vitest";
import { Effect, FileSystem, Schema, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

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

/** The commands of a harness settings file, under each event. */
const SettingsCommandsSchema = Schema.fromJsonString(
  Schema.Struct({
    hooks: Schema.Record(
      Schema.String,
      Schema.Array(
        Schema.Struct({ hooks: Schema.Array(Schema.Struct({ command: Schema.String })) }),
      ),
    ),
  }),
);

/**
 * Runs every hook command of a harness settings file through `sh`, as a harness does, in the order
 * the file lists them; each must exit 0. Returns what each printed.
 */
export const runSettingsHooks = Effect.fnUntraced(function* (settingsPath: string, cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const { hooks } = yield* Schema.decodeUnknownEffect(SettingsCommandsSchema)(
    yield* fs.readFileString(settingsPath),
  );
  const commands = Object.values(hooks)
    .flat()
    .flatMap((group) => group.hooks.map(({ command }) => command));
  return yield* Effect.forEach(commands, (command) =>
    runProcess("sh", ["-c", command], { cwd }).pipe(
      Effect.tap((run) => Effect.sync(() => expectProcessSuccess(run))),
      Effect.map(({ stdout }) => stdout.trim()),
    ),
  );
});

/** Asserts that an external process exited 0, showing its stderr when it did not. */
export const expectProcessSuccess = (result: {
  readonly exitCode: number;
  readonly stderr?: string;
}) => {
  expect(result.exitCode, result.stderr).toBe(ChildProcessSpawner.ExitCode(0));
};
