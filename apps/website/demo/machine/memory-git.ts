import { Effect } from "effect";
import { GitCommandError, type GitService } from "@tackup/cli/core";
import type { MemoryVolume } from "./memory-volume.ts";

/** The directories from `directory` up to the root, nearest first; the root itself is never a repository. */
const ancestors = (directory: string): ReadonlyArray<string> => {
  if (directory === "/") return [];
  const parent = directory.slice(0, directory.lastIndexOf("/"));
  return [directory, ...ancestors(parent === "" ? "/" : parent)];
};

/**
 * Git discovery over a memory volume: a directory holding a `.git` folder is a repository with one
 * worktree on `main`, and any directory below it belongs to it. Linked worktrees are not modeled.
 */
export const makeMemoryGit = (volume: MemoryVolume): GitService => {
  const repositoryRoot = (cwd: string, args: ReadonlyArray<string>) =>
    Effect.suspend(() => {
      const real = volume.exists(cwd) ? volume.realpath(cwd) : undefined;
      const root =
        real === undefined
          ? undefined
          : ancestors(real).find(
              (directory) =>
                volume.exists(`${directory}/.git`) &&
                volume.stat(`${directory}/.git`).type === "directory",
            );
      return root === undefined
        ? Effect.fail(
            new GitCommandError({
              args: [...args],
              code: "git-process-failed",
              command: "git",
              cwd,
              exitCode: 128,
              message: "Git exited with code 128.",
              phase: "exit",
              stderr: "fatal: not a git repository (or any of the parent directories): .git\n",
            }),
          )
        : Effect.succeed(root);
    });

  return {
    resolveCommonDirectory: (cwd) =>
      repositoryRoot(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).pipe(
        Effect.map((root) => `${root}/.git`),
      ),
    listWorktrees: (cwd) =>
      repositoryRoot(cwd, ["worktree", "list", "--porcelain", "-z"]).pipe(
        Effect.map((root) => [
          { path: root, bare: false, detached: false, branch: "refs/heads/main" },
        ]),
      ),
    // The demo commits nothing, so only ignoring keeps a path out. Only the root `.gitignore` is
    // read, and a rule matches the path it names or a folder above it, as Git does without
    // patterns; a rule ending in `/` names only a folder, never a link.
    ignoredOrTracked: (cwd, paths) =>
      repositoryRoot(cwd, ["check-ignore", "--no-index", "--", ...paths]).pipe(
        Effect.map((root) => {
          const file = `${root}/.gitignore`;
          const rules = volume.exists(file)
            ? new TextDecoder()
                .decode(volume.readFile(file))
                .split("\n")
                .map((line) => line.trim())
                .filter((line) => line !== "" && line.startsWith("#") === false)
                .map((line) => ({
                  folderOnly: line.endsWith("/"),
                  name: line.replace(/^\//, "").replace(/\/$/, ""),
                }))
            : [];
          return paths.filter((path) =>
            rules.some(
              ({ folderOnly, name }) =>
                (folderOnly === false && path === name) || path.startsWith(`${name}/`),
            ),
          );
        }),
      ),
  };
};
