import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkout } from "../shared/checkout.ts";
import { buildCommit, commitsAhead } from "./commit.ts";

const refusal = "Set TACK_BUILD_COMMIT to the exported commit's 7–40 character hash.";
const roots: Array<string> = [];
afterEach(() => {
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});
const temporaryRoot = () => {
  const root = mkdtempSync(join(tmpdir(), "tack-build-commit-"));
  roots.push(root);
  return root;
};

describe("buildCommit", () => {
  it("stamps the override when it is a 7 to 40 character hexadecimal hash", () => {
    expect(buildCommit(checkout, { TACK_BUILD_COMMIT: "abcdef0" })).toBe("abcdef0");
    expect(buildCommit(checkout, { TACK_BUILD_COMMIT: "a".repeat(40) })).toBe("a".repeat(40));
  });

  it("refuses an empty, short, long or non-hexadecimal override", () => {
    for (const stamp of ["", "abcdef", "a".repeat(41), "ABCDEF0", "not-a-hash"])
      expect(() => buildCommit(checkout, { TACK_BUILD_COMMIT: stamp })).toThrow(refusal);
  });

  // An exported checkout has no `.git`, so the history is built here.
  it("abbreviates HEAD to 12 characters without an override", () => {
    const repository = temporaryRoot();
    const git = (...args: ReadonlyArray<string>) =>
      execFileSync(
        "git",
        ["-C", repository, "-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args],
        { encoding: "utf8" },
      ).trim();
    git("init", "--quiet");
    git("commit", "--quiet", "--allow-empty", "--message", "start");
    const head = git("rev-parse", "HEAD");

    expect(buildCommit(repository, {})).toBe(head.slice(0, 12));
  });

  it("refuses a folder that has no Git history and no override", () => {
    expect(() => buildCommit(temporaryRoot(), {})).toThrow(refusal);
  });
});

describe("commitsAhead", () => {
  it("is 0 where Git cannot compare with origin/main", () => {
    expect(commitsAhead(temporaryRoot())).toBe(0);
  });
});
