import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Creates a `git` shim that logs the working directory and arguments. `logging` then runs the real
 * git, `failing` fails the calls that reach a remote (`ls-remote`, `fetch`, `clone`) as an unreachable network would, and runs the rest, and `slow`
 * logs, touches `ls-remote.started` and pauses before the first `ls-remote`, then runs the real git.
 */
export const makeGitShim = async (
  parent: string,
  mode: "logging" | "failing" | "slow",
  pauseSeconds = 3,
): Promise<{
  readonly directory: string;
  readonly log: string;
  readonly started: string;
  readonly env: Record<string, string>;
}> => {
  const directory = await mkdtemp(join(parent, "shim-"));
  const log = join(directory, "git.log");
  const started = join(directory, "ls-remote.started");
  const real = Bun.which("git") ?? "/usr/bin/git";
  const record = `printf '%s\\t%s\\n' "$PWD" "$*" >> '${log}'\n`;
  const script =
    mode === "failing"
      ? `#!/bin/sh\n${record}case " $* " in *" ls-remote "*|*" fetch "*|*" clone "*) echo 'fatal: unable to access: Could not resolve host: github.com' >&2; exit 128;; esac\nexec '${real}' "$@"\n`
      : mode === "slow"
        ? `#!/bin/sh\n${record}case " $* " in *" ls-remote "*) touch '${started}'; sleep ${pauseSeconds};; esac\nexec '${real}' "$@"\n`
        : `#!/bin/sh\n${record}exec '${real}' "$@"\n`;
  await writeFile(join(directory, "git"), script);
  await chmod(join(directory, "git"), 0o755);
  await writeFile(log, "");
  return { directory, log, started, env: { PATH: `${directory}:${process.env["PATH"] ?? ""}` } };
};

/** The lines a git shim logged. */
export const shimCalls = async (log: string): Promise<ReadonlyArray<string>> =>
  (await readFile(log, "utf8")).split("\n").filter((line) => line.length > 0);
