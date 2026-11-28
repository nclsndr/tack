import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkFigures, figureReportLines } from "./check.ts";
import { figureContracts, figureExamples, figureReference } from "./reference.ts";
import { figureCatalog } from "./catalog.ts";

describe("the figure reference", () => {
  it("documents only catalog components", () => {
    expect(figureContracts.every((contract) => Object.hasOwn(figureCatalog, contract.name))).toBe(
      true,
    );
    const text = figureReference()
      .map((page) => page.text)
      .join("\n");
    expect(text).toContain("# `ArchitectureMap`");
    expect(text).toContain("| `lenses` | No |");
    expect(text).toContain("# `FileTree`");
    expect(text).toContain("# `Figure`");
    expect(text).toContain("# `System`");
    expect(text).toContain("# `Schema`");
    expect(text).toContain("# `Walkthrough`");
    expect(text).toContain("| `steps` | Yes |");
    expect(text).toContain("# `Chart`");
    expect(text).toContain("| `scenarios` | No |");
    // Schema has two worked examples: a SQL schema and a domain model.
    expect(text).toContain("## Worked example: a domain model");
    expect(text).toContain("| `tables` | Yes |");
    expect(text).toContain("`stroke-muted`");
    // An example holding a fence is fenced with four backticks, so the page stays valid Markdown.
    expect(text).toContain("````mdx\n<FileTree");
  });

  it("gives each component a page of its own that the index links", () => {
    const [index, ...pages] = figureReference();
    expect(index?.path).toBe("figure-components.md");
    expect(pages.map((page) => page.path)).toEqual([
      "figures/architecture-map.md",
      "figures/file-tree.md",
      "figures/system.md",
      "figures/schema.md",
      "figures/figure.md",
      "figures/walkthrough.md",
      "figures/chart.md",
    ]);
    for (const [page, contract] of pages.map((one, at) => [one, figureContracts[at]] as const)) {
      expect(index?.text, page.path).toContain(`[\`${contract?.name}\`](${page.path})`);
      expect(page.text, page.path).toMatch(new RegExp(`^# \`${contract?.name}\`\n`));
      // A page holds one component: the next component's heading belongs to its own page.
      expect(page.text.match(/^# /gm), page.path).toHaveLength(1);
    }
    expect(index?.text).toContain("## Token classes");
  });

  it("gives worked examples that pass the figure check", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "tack-figure-reference-")));
    await writeFile(
      join(root, "web-imports.ts"),
      [
        "export const links = [",
        '  { from: "pages-home", to: "api-orders" },',
        '  { from: "pages-account", to: "api-orders", label: "POST /api/orders" },',
        '  { from: "api-orders", to: "db-orders", label: "INSERT" },',
        '  { from: "jobs-billing", to: "db-orders", label: "SELECT" },',
        "];",
      ].join("\n"),
    );
    const pages = await Promise.all(
      figureExamples().map(async (example) => {
        const path = join(root, `${example.name}.mdx`);
        await writeFile(path, `# ${example.name}\n\n${example.source}\n`);
        return path;
      }),
    );
    const report = await checkFigures(pages);
    expect(figureReportLines(report, root)).toEqual([
      "ArchitectureMap.mdx",
      "  web-architecture: ok",
      "FileTree.mdx",
      "  release-on-disk: ok",
      "System.mdx",
      "  capture-path: ok",
      "Schema.mdx",
      "  parcel-schema: ok",
      "Schema-domain-model.mdx",
      "  source-domain: ok",
      "Figure.mdx",
      "  update-pipeline: ok",
      "Walkthrough.mdx",
      "  first-sync: ok",
      "Chart.mdx",
      "  sync-time: ok",
    ]);
  });
});
