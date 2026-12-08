import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RsbuildPlugin } from "@rsbuild/core";
import { stampPath, stampPlugin, writeChanged, writeStamps } from "./engine-stamps.ts";
import { loadDocuments, readerSettingsFor, servedFactsOf } from "./source.test-support.ts";
import type { ReaderDocument } from "./types.ts";

const temporary: string[] = [];
/** A document's authored links, as an analysis keeps them. */
const linksOf = (document: ReaderDocument) => servedFactsOf(document).links;
/** A page's text with the title its frontmatter needs. */
const titled = (title: string, body: string) => `---\ntitle: ${title}\n---\n\n${body}`;
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

/**
 * A docs folder of three pages: `a.mdx` links to the missing `b.mdx`, and `a.mdx` and `d.mdx` both
 * cite one fragment outside the pages. `c.mdx` draws on nothing.
 */
async function site() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tack-reader-stamps-")));
  temporary.push(root);
  await mkdir(join(root, "pages"));
  await mkdir(join(root, "parts"));
  const files: Record<string, string> = {
    "pages/a.mdx": titled(
      "A",
      'import Fragment from "../parts/fragment.mdx"\n\nSee [B](./b.mdx).\n\n<Fragment />\n',
    ),
    "pages/c.mdx": titled("C", "Own text.\n"),
    "pages/d.mdx": titled("D", 'import Fragment from "../parts/fragment.mdx"\n\n<Fragment />\n'),
    "parts/fragment.mdx": "Fragment text.\n",
  };
  await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(root, name), text)));
  const config = await readerSettingsFor(root, {
    content: [{ root: "pages", include: ["*.mdx"], exclude: [] }],
  });
  const written = new Map<string, string>();
  const cache = join(root, ".cache");
  const page = (name: string) => join(root, "pages", name);
  return {
    root,
    page,
    cache,
    /** Loads the documents again and writes their stamps, as the engine does after a save. */
    stamp: async () =>
      (await writeStamps(cache, await loadDocuments(config), written, linksOf))
        .map((path) => path.slice(root.length + "/pages/".length))
        .sort(),
  };
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

describe("writeStamps", () => {
  it("writes each page's stamp once, then nothing while the corpus stays the same", async () => {
    const { stamp, cache, page } = await site();

    expect(await stamp()).toEqual(["a.mdx", "c.mdx", "d.mdx"]);
    expect(await exists(stampPath(cache, page("a.mdx")))).toBe(true);
    expect(await stamp()).toEqual([]);
  });

  it("writes no stamp for an edit of a page's own text: the save compiles it", async () => {
    const { stamp, page } = await site();
    await stamp();
    await writeFile(page("c.mdx"), titled("C", "Edited text.\n"));

    expect(await stamp()).toEqual([]);
  });

  it("rewrites only the stamp of the page that links to an added page, beside the new one", async () => {
    const { stamp, page } = await site();
    await stamp();
    await writeFile(page("b.mdx"), titled("B", "New page.\n"));

    expect(await stamp()).toEqual(["a.mdx", "b.mdx"]);
  });

  it("rewrites the stamps of the pages that cite a changed fragment, and no other", async () => {
    const { stamp, root } = await site();
    await stamp();
    await writeFile(join(root, "parts", "fragment.mdx"), "Edited fragment.\n");

    expect(await stamp()).toEqual(["a.mdx", "d.mdx"]);
  });

  it("forgets a removed page and deletes its stamp, so the page comes back with a stamp", async () => {
    const { stamp, cache, page } = await site();
    await stamp();
    await rm(page("c.mdx"));

    expect(await stamp()).toEqual([]);
    expect(await exists(stampPath(cache, page("c.mdx")))).toBe(false);
    await writeFile(page("c.mdx"), titled("C", "Own text.\n"));
    expect(await stamp()).toEqual(["c.mdx"]);
  });
});

describe("a cited file removed before the stamps are written", () => {
  it("still stamps the pages that cite it, as changed", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "tack-reader-stamps-")));
    temporary.push(root);
    await mkdir(join(root, "pages"));
    await writeFile(
      join(root, "pages", "a.mdx"),
      titled("A", 'import Fragment from "./fragment.mdx"\n\n<Fragment />\n'),
    );
    await writeFile(join(root, "pages", "fragment.mdx"), "Fragment text.\n");
    const documents = await loadDocuments(
      await readerSettingsFor(root, {
        content: [{ root: "pages", include: ["a.mdx"], exclude: [] }],
      }),
    );
    const written = new Map<string, string>();
    await writeStamps(join(root, ".cache"), documents, written, linksOf);
    await rm(join(root, "pages", "fragment.mdx"));

    expect(await writeStamps(join(root, ".cache"), documents, written, linksOf)).toEqual([
      join(root, "pages", "a.mdx"),
    ]);
  });
});

describe("stampPlugin", () => {
  it("makes each Markdown page depend on its stamp and leaves its code as it is", () => {
    const transforms: { test: RegExp; handler: (context: unknown) => unknown }[] = [];
    const api = {
      transform: (descriptor: { test: RegExp }, handler: (context: unknown) => unknown) => {
        transforms.push({ test: descriptor.test, handler });
      },
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The plugin calls only `transform` of Rsbuild's API, synchronously.
    void stampPlugin("/cache").setup(api as unknown as Parameters<RsbuildPlugin["setup"]>[0]);
    const dependencies: string[] = [];
    const [transform] = transforms;

    expect(transform?.test.test("page.mdx")).toBe(true);
    expect(transform?.test.test("page.md")).toBe(true);
    expect(transform?.test.test("page.tsx")).toBe(false);
    expect(
      transform?.handler({
        code: "compiled",
        resourcePath: "/Users/ada/app/docs/page.mdx",
        addDependency: (path: string) => dependencies.push(path),
      }),
    ).toBe("compiled");
    expect(dependencies).toEqual([stampPath("/cache", "/Users/ada/app/docs/page.mdx")]);
  });
});

describe("writeChanged", () => {
  it("writes a file only when its text changed", async () => {
    const { root } = await site();
    const path = join(root, "generated.ts");

    expect(await writeChanged(path, "one")).toBe(true);
    expect(await writeChanged(path, "one")).toBe(false);
    expect(await writeChanged(path, "two")).toBe(true);
  });
});
