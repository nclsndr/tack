import { describe, expect, it } from "vitest";
import { testFolder } from "@tackup/test-kit/folders";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { searchPages } from "@tackup/docs/search";
import { loadPages, readerSettingsFor } from "./source.test-support.ts";

describe("reader search corpus entry", () => {
  it("searches included pages and imported data with saved physical citations on every load", async () => {
    const root = await testFolder();
    await mkdir(join(root, "reader"));
    const page = join(root, "reader/page.mdx");
    const fragment = join(root, "reader/fragment.mdx");
    const data = join(root, "reader/data.ts");
    await Promise.all([
      writeFile(
        page,
        '---\ntitle: Search host\n---\n\nimport Fragment from "./fragment.mdx"\n\n<Fragment />\n',
      ),
      writeFile(fragment, 'import { steps } from "./data.ts"\n\n<Walkthrough steps={steps} />\n'),
      writeFile(data, 'export const steps = [{ title: "Hidden needle" }];\n'),
    ]);
    const config = await readerSettingsFor(root, {
      content: [{ root: "reader", include: ["*.mdx"], exclude: ["fragment.mdx"] }],
    });
    const first = searchPages(await loadPages(config), { query: "hidden needle" });
    expect(first.total).toBe(1);
    expect(first.hits[0]!.document).toMatchObject({
      path: page,
      relativePath: "reader/page.mdx",
      route: "/docs/source/docs/reader/page",
    });
    const match = first.hits[0]!.matches.find((entry) => entry.source.path === fragment);
    expect(match).toMatchObject({
      id: `${fragment}:3:3`,
      source: { path: fragment, startLine: 3, endLine: 3 },
      contributors: [
        { path: data, startLine: 1, endLine: 1, kind: "data" },
        { path: page, startLine: 7, endLine: 7 },
      ],
    });
    expect(match!.excerpt).toContain("Hidden needle");
    await writeFile(data, 'export const steps = [{ title: "Updated needle" }];\n');
    const pages = await loadPages(config);
    expect(searchPages(pages, { query: "hidden needle" }).total).toBe(0);
    const updated = searchPages(pages, { query: "updated needle" }).hits[0]!.matches.find(
      (entry) => entry.source.path === fragment,
    );
    expect(updated!.id).toBe(match!.id);
    expect(updated!.version).not.toBe(match!.version);
  });
});
