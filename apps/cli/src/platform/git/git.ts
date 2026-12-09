import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Effect, Layer, Stream } from "effect";
import {
  Git,
  GitCommandError,
  GitOutputParseError,
  type GitCommand,
  type GitService,
} from "../../services/git.ts";
import { parseGitWorktreeList } from "./worktree-list.ts";

const parseCommandOutput = (output: string, command: string) => {
  const lines = output.split(/\r?\n/);
  const withoutTrailingLine = lines.at(-1) === "" ? lines.slice(0, -1) : lines;
  const value = withoutTrailingLine[0];

  return withoutTrailingLine.length === 1 && value !== undefined && value !== ""
    ? Effect.succeed(value)
    : Effect.fail(
        new GitOutputParseError({
          command,
          message: "Git returned an empty or multi-line path.",
        }),
      );
};

const runGitCommand = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  command: GitCommand,
): Effect.Effect<{ readonly stderr: string; readonly stdout: string }, GitCommandError> =>
  Effect.scoped(
    Effect.gen(function* () {
      const process = yield* spawner
        .spawn(ChildProcess.make("git", command.args, { cwd: command.cwd }))
        .pipe(
          Effect.mapError(
            (error) =>
              new GitCommandError({
                args: [...command.args],
                code: "git-process-spawn-failed",
                command: "git",
                cwd: command.cwd,
                message: error.message,
                phase: "spawn",
                stderr: "",
              }),
          ),
        );

      const output = yield* Effect.all(
        {
          stderr: process.stderr.pipe(Stream.decodeText, Stream.mkString),
          stdout: process.stdout.pipe(Stream.decodeText, Stream.mkString),
        },
        { concurrency: "unbounded" },
      ).pipe(
        Effect.mapError(
          (error) =>
            new GitCommandError({
              args: [...command.args],
              code: "git-process-failed",
              command: "git",
              cwd: command.cwd,
              message: error.message,
              phase: "output",
              stderr: "",
            }),
        ),
      );

      const exitCode = yield* process.exitCode.pipe(
        Effect.mapError(
          (error) =>
            new GitCommandError({
              args: [...command.args],
              code: "git-process-failed",
              command: "git",
              cwd: command.cwd,
              message: error.message,
              phase: "exit",
              stderr: output.stderr,
            }),
        ),
      );

      if (exitCode !== ChildProcessSpawner.ExitCode(0)) {
        return yield* new GitCommandError({
          args: [...command.args],
          code: "git-process-failed",
          command: "git",
          cwd: command.cwd,
          exitCode,
          message: `Git exited with code ${exitCode}.`,
          phase: "exit",
          stderr: output.stderr,
        });
      }

      return output;
    }),
  );

/** Builds the Git discovery capability over an injectable child-process service. */
export const makeGitService = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
): GitService => ({
  resolveCommonDirectory: (cwd) =>
    Effect.gen(function* () {
      const output = yield* runGitCommand(spawner, {
        args: ["rev-parse", "--path-format=absolute", "--git-common-dir"],
        cwd,
      });
      return yield* parseCommandOutput(output.stdout, "git rev-parse --git-common-dir");
    }),
  listWorktrees: (cwd) =>
    Effect.gen(function* () {
      const output = yield* runGitCommand(spawner, {
        args: ["worktree", "list", "--porcelain", "-z"],
        cwd,
      });
      return yield* parseGitWorktreeList(output.stdout);
    }),
  // `check-ignore --no-index` asks the ignore rules alone, also for a path not on disk yet; it
  // exits 1 when it matches none, and prints each path as given, which it would quote only for
  // characters a harness folder or a portable resource name never holds. `ls-files` names what
  // Git tracks: the path itself, or for a folder path ending in `/`, anything below it.
  ignoredOrTracked: (cwd, paths) =>
    Effect.all({
      ignored: runGitCommand(spawner, {
        args: ["check-ignore", "--no-index", "--", ...paths],
        cwd,
      }).pipe(
        Effect.map(({ stdout }) => stdout.split(/\r?\n/)),
        Effect.catchIf(
          (error) => error.exitCode === 1,
          () => Effect.succeed<ReadonlyArray<string>>([]),
        ),
      ),
      tracked: runGitCommand(spawner, {
        args: ["--literal-pathspecs", "ls-files", "-z", "--", ...paths],
        cwd,
      }).pipe(Effect.map(({ stdout }) => stdout.split("\0"))),
    }).pipe(
      Effect.map(({ ignored, tracked }) =>
        paths.filter(
          (path) =>
            ignored.includes(path) ||
            tracked.some((file) => file === path || (path.endsWith("/") && file.startsWith(path))),
        ),
      ),
    ),
});

/** Provides the process-backed Git service using the platform child-process implementation. */
export const GitLive = Layer.effect(
  Git,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    return makeGitService(spawner);
  }),
);
