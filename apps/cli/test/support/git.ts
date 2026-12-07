import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, resolve, sep } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { Effect } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { expectProcessSuccess, runProcess } from "./process.ts";

/**
 * The child environment changes that remove every `GIT_*` variable of this process. The global
 * setup (`test/setup/git-isolation.ts` at the repository root) drops the inherited ones; a test can
 * stub one after it ran, and fixture Git still drops it.
 */
const withoutGitVariables = (): Readonly<Record<string, undefined>> =>
  Object.fromEntries(
    Object.keys(process.env).flatMap((name) =>
      name.startsWith("GIT_") === true ? [[name, undefined]] : [],
    ),
  );

/** What a fixture Git command reaches outside its own repository. */
type GitReach =
  | { readonly _tag: "local" }
  | { readonly _tag: "locations"; readonly verb: string; readonly locations: ReadonlyArray<string> }
  | { readonly _tag: "remote-or-location"; readonly name: string }
  | { readonly _tag: "no-destination" };

/**
 * Reads where a fixture Git command sends or links commits: a push destination, the URL of an
 * added remote, or the repository a clone copies. Options are skipped; every other command is
 * local.
 */
const gitReach = (args: ReadonlyArray<string>): GitReach => {
  const [command, ...rest] = args;
  const operands = rest.filter((argument) => argument.startsWith("-") === false);
  const [first, second] = operands;
  if (command === "push")
    return first === undefined
      ? { _tag: "no-destination" }
      : { _tag: "remote-or-location", name: first };
  if (command === "remote" && (first === "add" || first === "set-url") && second !== undefined)
    return { _tag: "locations", verb: "adds remotes at", locations: operands.slice(-1) };
  if (command === "clone" && first !== undefined)
    return { _tag: "locations", verb: "clones", locations: [first] };
  return { _tag: "local" };
};

const temporaryRoots = () => {
  const temporary = tmpdir();
  return [resolve(temporary), realpathSync(temporary)];
};

const isUnderTemporary = (location: string) => {
  const path = location.startsWith("file://") ? location.slice("file://".length) : location;
  return (
    isAbsolute(path) === true &&
    temporaryRoots().some((root) => resolve(path).startsWith(`${root}${sep}`))
  );
};

/**
 * Why fixture Git must not reach these locations, or `undefined` when each is a local folder
 * under the temporary directory. A fixture that pushes or links anywhere else could publish to a
 * real repository.
 */
const refusalOutsideTemporary = (
  verb: string,
  locations: ReadonlyArray<string>,
): string | undefined => {
  const outside = locations.filter((location) => isUnderTemporary(location) === false);
  return outside.length === 0
    ? undefined
    : `Fixture Git only ${verb} local folders under ${tmpdir()}; it refused ${outside
        .map((location) => JSON.stringify(location))
        .join(", ")}.`;
};

/** The refusal for a push that names no destination, which Git would resolve from config. */
const noDestinationRefusal =
  "Fixture Git only pushes to a named destination; give push a remote or a folder.";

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
