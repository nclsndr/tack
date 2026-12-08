import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exampleRoot } from "../../examples/example.ts";
import { analyzeCorpusDocument, type CorpusLoadOptions } from "../source.ts";
import { readerSettingsFor, testResource } from "../source.test-support.ts";
import { rebuildDocument } from "./facts.ts";

/** Pages that use every part of the analysis, and the files they import from `parts/`. */
const files = {
  "page.mdx": [
    "---",
    "title: Every part",
    "type: walkthrough",
    "status: draft",
    "tags: [rebuild, facts]",
    "---",
    "",
    'import { steps } from "./parts/steps.ts"',
    'import Fragment from "./parts/fragment.mdx"',
    'import Custom from "./parts/custom.tsx"',
    'import { Walkthrough } from "@tackup/docs"',
    "",
    "export const rows = [{ label: 'Inline row', value: 1 }];",
    "",
    "# Every part",
    "",
    "A **readable** paragraph with a [link](./plain.mdx).",
    "",
    '<Walkthrough id="steps" steps={steps} />',
    "",
    "<Table rows={rows} />",
    "",
    "<Fragment />",
    "",
    "<Custom />",
    "",
    '<Question id="storage" title="Where do batches live?">',
    "Pick one.",
    "</Question>",
    "",
  ].join("\n"),
  "plain.mdx": "---\ntitle: Plain\n---\n\nOne paragraph.\n\n```ts\nconst x = 1;\n```\n",
  "empty.mdx": "---\ntitle: Empty\n---\n",
  "untitled.mdx": "# Heading title\n\nNo frontmatter.\n",
  "crlf.mdx": "---\r\ntitle: Windows\r\n---\r\n\r\nFirst line.\r\n\r\nSecond line.\r\n",
  "host.md": '---\ntitle: Host\n---\n\nimport Windows from "./parts/windows.mdx"\n\n<Windows />\n',
  "parts/steps.ts":
    'import { more } from "./more.ts";\nexport const steps = [{ title: "Imported step" }, ...more];\n',
  "parts/more.ts": 'export const more = [{ title: "Nested step" }];\n',
  "parts/fragment.mdx":
    'import Inner from "./inner.mdx"\n\nexport const data = [{ label: "Fragment data" }];\n\nFragment text.\n\n<Chart data={data} />\n\n<Inner />\n',
  "parts/inner.mdx": "Inner fragment text.\n",
  "parts/windows.mdx": "Fragment line one.\r\n\r\nFragment line two.\r\n",
  "parts/custom.tsx":
    "export default function Custom() { return <div />; }\n\nexport const readerReadable = `Custom readable`;\n",
};
const fixturePages = Object.keys(files).filter((name) => name.startsWith("parts/") === false);

let directory: string;

beforeAll(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), "tack-reader-facts-")));
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      await mkdir(dirname(join(directory, "docs", name)), { recursive: true });
      await writeFile(join(directory, "docs", name), text);
    }),
  );
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** The Markdown pages under `root`'s `folders`, by their path from `root`. */
const pagesUnder = async (root: string, folders: readonly string[]) =>
  (
    await Promise.all(
      folders.map(async (folder) =>
        (await readdir(join(root, folder), { recursive: true }))
          .filter((name) => [".md", ".mdx"].includes(extname(name)) === true)
          .map((name) => join(folder, name)),
      ),
    )
  ).flat();

/** Each page analyzed in full, and the pages whose analysis failed, by their path from `root`. */
async function analyzedPages(
  root: string,
  pages: readonly string[],
  options: Partial<CorpusLoadOptions> = {},
) {
  const config = await readerSettingsFor(root, {
    content: [{ root: ".", include: ["**/*.md", "**/*.mdx"], exclude: [] }],
  });
  const settled = await Promise.allSettled(
    pages.map((page) =>
      analyzeCorpusDocument(
        config,
        { relativeRoot: root, resource: testResource(config), validateMetadata: false, ...options },
        `${root}/${page}`,
      ),
    ),
  );
  return {
    analyzed: settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])),
    failed: pages.filter((_, index) => settled[index]?.status === "rejected"),
  };
}

const fixture = (options: Partial<CorpusLoadOptions> = {}) =>
  analyzedPages(
    directory,
    fixturePages.map((name) => join("docs", name)),
    options,
  );

describe("rebuildDocument", () => {
  it("rebuilds every analyzed page exactly from its facts and the file texts", async () => {
    const titled = await fixture();
    const untitled = await fixture({ requireTitle: false });
    const example = await analyzedPages(
      exampleRoot,
      await pagesUnder(exampleRoot, ["docs", "handbook"]),
    );

    // Only the pages that fail by design are left out.
    expect(titled.failed).toEqual(["docs/untitled.mdx"]);
    expect(untitled.failed).toEqual([]);
    expect(example.failed).toEqual(["docs/drafts/broken.mdx"]);
    const page = titled.analyzed.find(({ document }) => document.path.endsWith("page.mdx"));
    expect(page?.facts.blocks.some((block) => block.ownReadable === undefined)).toBe(true);
    expect(page?.document.questions?.length).toBe(1);
    expect(page?.texts.size).toBe(3);
    [...titled.analyzed, ...untitled.analyzed, ...example.analyzed].forEach(
      ({ document, facts, texts, place }) =>
        expect(rebuildDocument(facts, texts, place), document.path).toStrictEqual(document),
    );
  });

  it("keeps no field a rebuild derives", async () => {
    const { analyzed } = await fixture();

    analyzed.forEach(({ facts }) => {
      expect(Object.keys(facts)).toEqual(
        expect.not.arrayContaining([
          "id",
          "path",
          "relativePath",
          "route",
          "searchText",
          "source",
          "resource",
        ]),
      );
      expect(facts.blocks.flatMap((block) => Object.keys(block))).toEqual(
        expect.not.arrayContaining(["id", "raw"]),
      );
    });
  });

  it("refuses to rebuild without the text of a file a block was cut from", async () => {
    const page = (await fixture()).analyzed.find(({ document }) =>
      document.path.endsWith("page.mdx"),
    );
    if (page === undefined) throw new Error("Expected the fixture page");
    const texts = new Map([...page.texts].filter(([path]) => path.endsWith("inner.mdx") === false));

    expect(() => rebuildDocument(page.facts, texts, page.place)).toThrow(/no text of .*inner\.mdx/);
  });

  it("names a page by one spelling of its path, however it was selected", async () => {
    const { analyzed } = await analyzedPages(directory, ["docs/parts/../page.mdx"]);
    const [page] = analyzed;
    if (page === undefined) throw new Error("Expected the fixture page");

    expect(relative(directory, page.document.path)).toBe(join("docs", "page.mdx"));
    expect(rebuildDocument(page.facts, page.texts, page.place)).toStrictEqual(page.document);
  });
});
