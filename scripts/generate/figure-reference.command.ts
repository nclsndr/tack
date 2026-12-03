#!/usr/bin/env bun
// Writes the component reference of the built-in write-reader-figures skill from the reader's
// figure contracts: an index and one page per component. A test fails until the shipped files
// match; run `bun run figures:reference`.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { figureReference } from "../../packages/reader/src/figures/reference.ts";

const references = join(
  import.meta.dirname,
  "../../packages/extension-docs/builtin/skills/write-reader-figures/references",
);
// The component pages are all generated: a page whose component is gone must not stay behind.
rmSync(join(references, "figures"), { recursive: true, force: true });
for (const page of figureReference()) {
  const target = join(references, page.path);
  await Bun.write(target, page.text);
  console.log(`Wrote ${target}`);
}
