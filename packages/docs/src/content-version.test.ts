import { expect, it } from "vitest";
import { analyzeDocument } from "./source.ts";
import { pageContentVersion } from "./content-version.ts";

const page = (text: string) => analyzeDocument("/docs/plan.mdx", text, { requireTitle: false });
const plan = page("# Plan\n\nOne.");

it("is the version of a page until its file or a block of another file it shows changes", () => {
  expect(pageContentVersion(page("# Plan\n\nOne."))).toBe(pageContentVersion(plan));
  // The blocks are the same: only their lines moved.
  expect(pageContentVersion(page("# Plan\n\n\nOne."))).not.toBe(pageContentVersion(plan));
  const [block] = plan.blocks;
  if (block === undefined) throw new Error("No block");
  expect(pageContentVersion({ ...plan, blocks: [...plan.blocks, block] })).not.toBe(
    pageContentVersion(plan),
  );
});
