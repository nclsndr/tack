import { BunServices } from "@effect/platform-bun";
import { Effect } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { expectProcessSuccess, runProcess } from "./process.ts";
import {
  gitReach,
  noDestinationRefusal,
  refusalOutsideTemporary,
  withoutGitVariables,
} from "./setup/git-isolation.ts";
/**
 * Git without the machine's configuration, without any inherited `GIT_*` variable and with a fixed
 * identity: a system git-lfs filter, a default branch, a signing rule of the operator, or a
 * `GIT_DIR` that a hook or `git rebase --exec` exported must not touch a fixture repository.
 */
const gitEnvironment = () => ({
  ...withoutGitVariables(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_LFS_SKIP_SMUDGE: "1",
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.com",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.com",
});

/** Why this Git command must not run, or `undefined` when it stays inside the temporary folder. */
const gitRefusal = Effect.fnUntraced(function* (cwd: string, arguments_: ReadonlyArray<string>) {
  const reach = gitReach(arguments_);
  switch (reach._tag) {
    case "local":
      return undefined;
    case "no-destination":
      return noDestinationRefusal;
    case "locations":
      return refusalOutsideTemporary(reach.verb, reach.locations);
    case "remote-or-location": {
      const remote = yield* runProcess(
        "git",
        ["remote", "get-url", "--push", "--all", reach.name],
        {
          cwd,
          environment: gitEnvironment(),
        },
      );
      const locations =
        remote.exitCode === ChildProcessSpawner.ExitCode(0)
          ? remote.stdout.split("\n").filter((line) => line !== "")
          : [reach.name];
      return refusalOutsideTemporary("pushes to", locations);
    }
    default: {
      const exhaustive: never = reach;
      return exhaustive;
    }
  }
});

/**
 * Runs Git against an isolated fixture and requires a zero exit status. It refuses a push, a
 * remote or a clone whose location is not a local folder under the temporary directory.
 */
export const runGit = Effect.fnUntraced(function* (cwd: string, arguments_: ReadonlyArray<string>) {
  const refusal = yield* gitRefusal(cwd, arguments_);
  if (refusal !== undefined) return yield* Effect.die(new Error(refusal));
  const result = yield* runProcess("git", arguments_, { cwd, environment: gitEnvironment() });
  expectProcessSuccess(result);
  return result;
});

/** {@link runGit} for promise-based tests: it requires success and resolves to Git's stdout. */
export const git = (cwd: string, args: ReadonlyArray<string>): Promise<string> =>
  Effect.runPromise(
    runGit(cwd, args).pipe(
      Effect.map((result) => result.stdout),
      Effect.scoped,
      Effect.provide(BunServices.layer),
    ),
  );
