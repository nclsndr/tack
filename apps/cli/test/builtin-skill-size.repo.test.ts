import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, it } from "vitest";
import { extensionBuiltIns, repositoryRoot, sourceEntrypoint } from "#test/support/paths.ts";

/**
 * Codex cuts a `$skill`-mentioned SKILL.md at 8,000 bytes, frontmatter included, and Cline cuts
 * every tool result past 8,000 characters by removing its middle. The whole file stays under both,
 * with room for the agent's wrapper. Move a branch to a reference instead of raising this.
 */
const skillFileBudget = 7000;
/**
 * Copilot CLI writes a tool result over 20 KiB to a temporary file and shows a preview, and Cline,
 * OpenCode and Pi page a read at about 50 KB. A reference stays under the tightest of them.
 */
const referenceBudget = 20 * 1024;

const builtins = resolve(dirname(sourceEntrypoint), "builtins");
/** The skills folder of the core's built-in source and of each extension's. */
const skillFolders = [
  join(builtins, "skills"),
  ...extensionBuiltIns.map((builtIn) => join(builtIn, "skills")),
];
const files = skillFolders.flatMap((skills) =>
  readdirSync(skills, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() === true && entry.name.endsWith(".md"))
    .map((entry) => relative(repositoryRoot, join(entry.parentPath, entry.name)))
    .map((path) => ({
      path,
      budget: path.endsWith("/SKILL.md") === true ? skillFileBudget : referenceBudget,
    })),
);

it("finds every built-in skill file and its references", () => {
  expect(files.filter(({ budget }) => budget === skillFileBudget).length).toBe(
    skillFolders.reduce((count, skills) => count + readdirSync(skills).length, 0),
  );
  expect(
    files.some(({ path }) =>
      path.startsWith(
        "packages/extension-docs/builtin/skills/write-reader-figures/references/figures/",
      ),
    ),
  ).toBe(true);
});

it.each(files)("keeps $path within $budget bytes", ({ path, budget }) => {
  expect(Buffer.byteLength(readFileSync(join(repositoryRoot, path), "utf8"))).toBeLessThanOrEqual(
    budget,
  );
});
