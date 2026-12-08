import { describe, expect, it } from "vitest";
import { authoredTree, type ParsedTrees } from "./parsed-source.ts";

describe("authoredTree", () => {
  it("returns the tree a load parsed for the same path and text, and a new one when either changes", () => {
    const trees: ParsedTrees = new Map();
    const tree = authoredTree("/docs/a.mdx", "# A\n", trees);

    expect(authoredTree("/docs/a.mdx", "# A\n", trees)).toBe(tree);
    expect(authoredTree("/docs/a.mdx", "# A again\n", trees)).not.toBe(tree);
    expect(authoredTree("/docs/b.mdx", "# A again\n", trees)).not.toBe(
      authoredTree("/docs/a.mdx", "# A again\n", trees),
    );
  });

  it("keeps nothing without a load's trees", () => {
    expect(authoredTree("/docs/a.mdx", "# A\n")).not.toBe(authoredTree("/docs/a.mdx", "# A\n"));
  });

  it.each([
    { path: "/docs/page.md", type: "html" },
    { path: "/docs/page.mdx", type: "mdxJsxFlowElement" },
  ])("parses $path by its extension", ({ path, type }) => {
    const tree = authoredTree(path, '---\ntitle: Page\n---\n\n<Icon name="house" />\n');

    expect(tree.children.map((node) => node.type)).toEqual(["yaml", type]);
  });
});
