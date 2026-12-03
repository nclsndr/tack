import { spawnSync } from "node:child_process";

/**
 * The commit a build stamps: `TACK_BUILD_COMMIT` when set, otherwise the checkout's `HEAD`
 * abbreviated to 12 characters. Anything but a 7 to 40 character hexadecimal hash fails the
 * build, so a checkout without Git history or a mistyped override never ships an empty stamp.
 */
export const buildCommit = (
  checkout: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string => {
  const commit = environment["TACK_BUILD_COMMIT"] ?? headCommit(checkout);
  if (commit === undefined || /^[0-9a-f]{7,40}$/.test(commit) === false)
    throw new Error("Set TACK_BUILD_COMMIT to the exported commit's 7–40 character hash.");
  return commit;
};

const headCommit = (checkout: string) => {
  const git = spawnSync("git", ["-C", checkout, "rev-parse", "--short=12", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return git.status === 0 ? git.stdout.trim() : undefined;
};

/** How many commits a checkout is ahead of `origin/main`, or 0 when Git cannot tell. */
export const commitsAhead = (checkout: string): number => {
  const { stdout } = spawnSync("git", ["rev-list", "--count", "origin/main..HEAD"], {
    cwd: checkout,
    encoding: "utf8",
  });
  return Number.parseInt(stdout.trim() || "0", 10);
};
