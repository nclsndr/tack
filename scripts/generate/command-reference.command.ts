#!/usr/bin/env bun
// Rewrites the generated parts of the website's command reference from the CLI grammar: the
// group tables of the overview and, on each group page, the part of every command's section
// between its markers. The prose around them is left as it is. A test fails until the pages match;
// run `bun run commands:reference`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commandGroups } from "../../apps/website/components/command-groups.ts";
import {
  loadCommandTree,
  regenerateOverview,
  regeneratePage,
} from "../../apps/website/components/command-reference.ts";

const pages = join(import.meta.dirname, "../../apps/website/docs/docs/reference/commands");
const tree = await loadCommandTree();

const rewrite = (file: string, regenerate: (page: string) => string) => {
  const path = join(pages, file);
  const page = readFileSync(path, "utf8");
  const next = regenerate(page);
  if (next !== page) {
    writeFileSync(path, next);
    console.log(`Wrote ${path}`);
  }
};

rewrite("../commands.mdx", (page) => regenerateOverview(page, tree));
for (const group of commandGroups)
  rewrite(`${group.slug}.mdx`, (page) => regeneratePage(page, tree));
