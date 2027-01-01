import { shellWord } from "@tackup/definitions";

/** The state directory `--state-dir` names before `--`, as `--state-dir DIR` or `--state-dir=DIR`. */
export const stateDirectoryArgument = (arguments_: ReadonlyArray<string>): string | undefined => {
  const terminator = arguments_.indexOf("--");
  const flags = terminator === -1 ? arguments_ : arguments_.slice(0, terminator);
  const index = flags.findIndex(
    (argument) => argument === "--state-dir" || argument.startsWith("--state-dir="),
  );
  const flag = flags[index];
  if (flag === undefined) return undefined;
  return flag === "--state-dir" ? flags[index + 1] : flag.slice("--state-dir=".length);
};

/**
 * A suggested `tack` command with the state directory the operator chose, so that running it reads
 * and writes the same state. The flag goes right after `tack`: words after `--` belong to a script.
 * A command that names a directory already, `tack upgrade`, which reads no state, and a command of
 * another program stay as they are, as every command does without a chosen directory.
 */
export const withStateDirectory = (
  argv: ReadonlyArray<string>,
  stateDirectory: string | undefined,
): ReadonlyArray<string> =>
  stateDirectory === undefined ||
  argv[0] !== "tack" ||
  argv[1] === "upgrade" ||
  stateDirectoryArgument(argv) !== undefined
    ? argv
    : ["tack", "--state-dir", stateDirectory, ...argv.slice(1)];

/** {@link withStateDirectory} for a command line, whose words are quoted for the shell already. */
export const lineWithStateDirectory = (line: string, stateDirectory: string | undefined): string =>
  withStateDirectory(
    line.split(" "),
    stateDirectory === undefined ? undefined : shellWord(stateDirectory),
  ).join(" ");
