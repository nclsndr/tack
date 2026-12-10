import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { figureReference } from "@tackup/docs/figure-reference";
import { repositoryRoot } from "../support/paths.ts";

const skill = join(repositoryRoot, "packages/extension-docs/builtin/skills/write-reader-figures");

it("ships the component reference generated from the reader's contracts", () => {
  // Run `bun run figures:reference` after changing a contract in packages/docs.
  const pages = figureReference();
  for (const page of pages)
    expect(readFileSync(join(skill, "references", page.path), "utf8"), page.path).toBe(page.text);
  // A component page that the contracts no longer generate must not stay behind.
  expect(readdirSync(join(skill, "references/figures")).toSorted()).toEqual(
    pages
      .map((page) => page.path)
      .filter((path) => path.startsWith("figures/"))
      .map((path) => path.slice("figures/".length))
      .toSorted(),
  );
});

it("teaches the catalog that exists, the figure check, and grounds as a default", () => {
  const text = readFileSync(join(skill, "SKILL.md"), "utf8");
  for (const name of [
    "ArchitectureMap",
    "System",
    "Links follow the data",
    "Schema",
    "Entity names in boxes",
    "FileTree",
    "`tree` block",
    "Walkthrough",
    "Chart",
    "tack source check",
  ])
    expect(text, name).toContain(name);
  // Removed components must not come back through the guidance.
  expect(text).not.toMatch(/\b(?:Flow)?Diagram\b/);
  expect(text.replaceAll(/\s+/g, " ")).toContain("It is a default the reader picks");
  // Authored figures, icons, callouts, tabs and terms are a reference the skill links.
  expect(text).toContain("references/document-components.md");
  expect(readFileSync(join(skill, "references/document-components.md"), "utf8")).toContain(
    "## Authored figures",
  );
});
