import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, resolve, sep } from "node:path";

/**
 * Whether a variable is one Git reads. Git exports `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`
 * and others to hooks and to the commands of `rebase --exec` or `bisect run`, and `GIT_CONFIG*`
 * can add any setting: a test that inherits them runs its fixture Git against the real clone.
 */
const isGitVariable = (name: string) => name.startsWith("GIT_");

/**
 * Removes every inherited `GIT_*` variable from this process, so the Git that a test, the CLI in
 * process or a spawned CLI starts finds only the repository of the folder it runs in. The global
 * setup calls it, and Vitest loads this module in every worker before any test file.
 */
export const dropInheritedGitVariables = () =>
  Object.keys(process.env)
    .filter(isGitVariable)
    .forEach((name) => {
      delete process.env[name];
    });

dropInheritedGitVariables();

/**
 * The child environment changes that remove every `GIT_*` variable of this process. A test can
 * stub one after the setup ran; fixture Git still drops it.
 */
export const withoutGitVariables = (): Readonly<Record<string, undefined>> =>
  Object.fromEntries(
    Object.keys(process.env).flatMap((name) => (isGitVariable(name) ? [[name, undefined]] : [])),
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
export const gitReach = (args: ReadonlyArray<string>): GitReach => {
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
export const refusalOutsideTemporary = (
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
export const noDestinationRefusal =
  "Fixture Git only pushes to a named destination; give push a remote or a folder.";
