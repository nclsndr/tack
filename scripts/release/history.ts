import { runLines } from "../shared/process.ts";

/** The titles of the commits after the last `v*` tag before `reference`, newest first; all when it has none. */
export const titlesSinceLastTag = (reference: string): ReadonlyArray<string> => {
  const [previous] = runLines("git", [
    "tag",
    "--merged",
    reference,
    "--list",
    "v*",
    "--sort=-v:refname",
  ]).filter((tag) => tag !== reference);
  return runLines("git", [
    "log",
    "--format=%s",
    previous === undefined ? reference : `${previous}..${reference}`,
  ]);
};

/** Each `v*` tag of the checkout and the commit it names. */
export const releaseTags = (): ReadonlyMap<string, string> =>
  new Map(
    runLines("git", ["tag", "--list", "v*"]).map((tag) => [
      tag,
      runLines("git", ["rev-list", "--max-count=1", tag])[0] ?? "",
    ]),
  );

/** The commit the checkout is at. */
export const headCommit = (): string => runLines("git", ["rev-parse", "HEAD"])[0] ?? "";
