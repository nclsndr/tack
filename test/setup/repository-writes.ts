import { execFileSync } from "node:child_process";
import { lstatSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { repositoryRoot } from "../support/paths.ts";
import { dropInheritedGitVariables } from "./git-isolation.ts";

/**
 * What an install, a build, a coverage run or the system makes in a checkout, in Git's patterns. A
 * new build output in `.gitignore` goes here too; the folders Tack links into, ignored there, do not.
 */
const generated = [
  "node_modules/",
  "dist/",
  "coverage/",
  ".vitest-reports/",
  ".cache/",
  "*.tsbuildinfo",
  ".DS_Store",
];

/**
 * Every path under `root` that Git does not track, the ignored ones included: the folders Tack links
 * into, such as `.claude/skills`, are ignored here, and a stray link there must show too.
 */
const untrackedPaths = (root: string) =>
  execFileSync(
    "git",
    ["ls-files", "--others", "-z", ...generated.map((pattern) => `--exclude=${pattern}`)],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter((path) => path !== "");

/** A path as the failure names it: a link with its target, which tells the test world it is from. */
const shown = (root: string, path: string) => {
  const absolute = join(root, path);
  return lstatSync(absolute, { throwIfNoEntry: false })?.isSymbolicLink() === true
    ? `${path} -> ${readlinkSync(absolute)}`
    : path;
};

/**
 * Records the untracked paths of the repository at `root` and returns a check that throws when
 * there are new ones, naming each.
 */
export const watchForNewPaths = (root: string) => {
  const before = new Set(untrackedPaths(root));
  return () => {
    const added = untrackedPaths(root).filter((path) => before.has(path) === false);
    if (added.length > 0)
      throw new Error(
        [
          `The test run left ${added.length} new ${added.length === 1 ? "path" : "paths"} in the repository:`,
          ...added.map((path) => `  ${shown(root, path)}`),
          "A test writes only in its own temporary folder: take one from `@tackup/test-kit/folders`, and give Tack its `cwd` or `--repository-cwd`.",
          "Remove what a test left, or the next run takes it for yours. If you or another tool added a path while the tests ran, run them again.",
        ].join("\n"),
      );
  };
};

/**
 * Fails a run whose tests left a new path in this repository. A watch run is left out: files are
 * added while it waits.
 */
export default function guardRepository(project: TestProject) {
  if (project.config.watch === true) return undefined;
  dropInheritedGitVariables();
  return watchForNewPaths(repositoryRoot);
}
