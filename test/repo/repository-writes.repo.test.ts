import { execFileSync } from "node:child_process";
import { readFileSync, symlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { seedFiles, testFolder } from "@tackup/test-kit/folders";
import { describe, expect, it } from "vitest";
import { watchForNewPaths } from "../setup/repository-writes.ts";
import { repositoryRoot } from "../support/paths.ts";

/** A Git repository in a temporary folder that ignores `.cursor/`, with one untracked note. */
const repository = async () => {
  const root = await testFolder({ ".gitignore": ".cursor/\ndist/\n", "note.md": "" });
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  return root;
};

describe("what a test run writes into the repository", () => {
  it("starts every test outside the repository, so a run without a folder cannot find it", () => {
    expect(relative(repositoryRoot, process.cwd())).toMatch(/^\.\./);
  });

  it("checks every run for new paths", () => {
    expect(readFileSync(join(repositoryRoot, "vitest.config.mts"), "utf8")).toMatch(
      /^\s*globalSetup: \[.*"\.\/test\/setup\/repository-writes\.ts"/m,
    );
  });

  it("names each new path, one in an ignored folder and a link's target included", async () => {
    const root = await repository();
    const check = watchForNewPaths(root);
    await seedFiles(root, { "out.json": "", ".cursor/commands/other.md": "" });
    symlinkSync("/tmp/tack-world-gone/write.md", join(root, ".cursor/commands/write.md"));

    expect(check).toThrow(
      [
        "The test run left 3 new paths in the repository:",
        "  .cursor/commands/other.md",
        "  .cursor/commands/write.md -> /tmp/tack-world-gone/write.md",
        "  out.json",
      ].join("\n"),
    );
  });

  it("accepts the paths that were there before, and those a build or an install makes", async () => {
    const root = await repository();
    const check = watchForNewPaths(root);
    await seedFiles(root, {
      "note.md": "changed",
      "apps/cli/dist/main.js": "",
      "node_modules/effect/index.js": "",
    });

    expect(check).not.toThrow();
  });
});
