import { expect, it } from "vitest";
import { analyzeDocument } from "./source.ts";
import { pageVersion } from "./source-version.ts";

const page = (text: string) => analyzeDocument("/docs/plan.mdx", text, { requireTitle: false });
const plan = page("# Plan\n\nOne.");

it("is the version of a page until its file or a block of another file it shows changes", () => {
  expect(pageVersion(page("# Plan\n\nOne."))).toBe(pageVersion(plan));
  // The blocks are the same: only their lines moved.
  expect(pageVersion(page("# Plan\n\n\nOne."))).not.toBe(pageVersion(plan));
  const [block] = plan.blocks;
  if (block === undefined) throw new Error("No block");
  expect(pageVersion({ ...plan, blocks: [...plan.blocks, block] })).not.toBe(pageVersion(plan));
});
