import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// Rspress's own MDX compile, the one its loader calls: the website and the reader engine use it.
import { compile } from "@rspress/core/dist/node/mdx/processor.js";
import { seedFiles, testFolder } from "@tackup/test-kit/folders";
import { readerMarkdown, websiteMarkdown } from "./markdown.ts";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const website = join(repository, "apps/website");
const websiteDocs = join(website, "docs");

/** Every Markdown and MDX page of the website's docs. */
async function websitePages(directory = websiteDocs): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory() === true) return websitePages(path);
      return /\.mdx?$/.test(entry.name) === true ? [path] : [];
    }),
  );
  return nested.flat().sort();
}

/** The part of an HTML syntax tree node the comparison reads. */
type TreeNode = {
  type: string;
  name?: string;
  position?: unknown;
  data?: unknown;
  children?: TreeNode[];
};

/**
 * The page's HTML tree as the compile renders it, without positions; the reader's `SourceBlock`
 * wrappers give way to the blocks they wrap.
 */
function rendered(node: TreeNode): unknown[] {
  if (node.type === "mdxJsxFlowElement" && node.name === "SourceBlock")
    return (node.children ?? []).flatMap(rendered);
  const copy = { ...node };
  delete copy.position;
  delete copy.data;
  return [
    node.children === undefined ? copy : { ...copy, children: node.children.flatMap(rendered) },
  ];
}

/** Compiles one page with Rspress and the given Markdown options, and returns its HTML tree. */
async function compiled(filepath: string, markdown: object): Promise<unknown> {
  let tree: TreeNode | undefined;
  const capture = () => (root: TreeNode) => {
    tree = structuredClone(root);
  };
  await compile({
    source: await readFile(filepath, "utf8"),
    filepath,
    docDirectory: websiteDocs,
    config: { markdown: { ...markdown, rehypePlugins: [capture] } },
    routeService: null,
    pluginDriver: null,
    addDependency: () => undefined,
  });
  if (tree === undefined) throw new Error(`${filepath}: no HTML tree captured.`);
  return rendered(tree);
}

describe("reader and website Markdown", () => {
  it("leaves the website's Markdown options to Rspress's defaults, as websiteMarkdown says", async () => {
    const config = await readFile(join(repository, "apps/website/rspress.config.ts"), "utf8");
    // A top-level key of `defineConfig({ … })`, two spaces in; `llms` pages also name `markdown`.
    expect(config).not.toMatch(/^ {2}markdown\s*:/m);
    expect(websiteMarkdown).toEqual({});
  });

  it("renders every website docs page the same through the reader's options", async () => {
    const pages = await websitePages();
    expect(pages.length).toBeGreaterThan(10);
    const different: string[] = [];
    for (const page of pages) {
      const asWebsite = await compiled(page, websiteMarkdown);
      // The website package is the pages' checkout: they import its components.
      const asReader = await compiled(page, readerMarkdown({ sourceRoot: website, pages: [] }));
      if (JSON.stringify(asWebsite) !== JSON.stringify(asReader))
        different.push(relative(websiteDocs, page));
    }
    expect(different).toEqual([]);
  }, 60_000);
});

describe("a page's frontmatter", () => {
  it.each([
    ["it reads", "---\ntitle: Rollout\n---\n\nText.\n", ["Text."]],
    ["it cannot read", "---\ntitle: Tack: the plan\n---\n\nText.\n", ["Text."]],
    [
      "it reads, with a rule and a heading under it",
      "---\ntitle: Rollout\n---\n---\nNext\n---\n\nText.\n",
      ["Next", "Text."],
    ],
  ])("never shows in the page when %s", async (_case, source, texts) => {
    const root = await testFolder();
    await seedFiles(root, { "page.md": source });
    const tree = await compiled(
      join(root, "page.md"),
      readerMarkdown({ sourceRoot: root, pages: [] }),
    );
    const shown = [...JSON.stringify(tree).matchAll(/"type":"text","value":"([^"]*)"/g)]
      .map(([, text]) => text)
      .filter((text) => text !== "\\n" && text !== "#");
    expect(shown).toEqual(texts);
  });
});
