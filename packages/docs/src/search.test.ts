import { describe, expect, it } from "vitest";
import { filterPages as browserFilterPages } from "./browser.ts";
import {
  defaultSearchLimit,
  filterPages,
  maximumSearchLimit,
  maximumSearchQueryLength,
  searchPages,
} from "./search.ts";
import type { ReaderPage, SourceBlock } from "./types.ts";
import * as definitions from "@tackup/definitions";

function block(readable: string, overrides: Partial<SourceBlock> = {}): SourceBlock {
  return {
    id: "/repo/page.mdx:6:8",
    version: "saved-version",
    kind: "paragraph",
    readable,
    raw: "PRIVATE RAW SOURCE",
    source: { path: "/repo/page.mdx", startLine: 6, endLine: 8 },
    contributors: [],
    ...overrides,
  };
}

function page(overrides: Partial<ReaderPage> = {}): ReaderPage {
  const blocks = overrides.blocks ?? [block("Configure the reader source")];
  return {
    id: "page",
    path: "/repo/page.mdx",
    relativePath: "page.mdx",
    route: "/page",
    title: "Reader guide",
    metadata: { title: "Reader guide", type: "reference", status: "draft", tags: ["setup"] },
    imports: [],
    source: "PRIVATE FULL DOCUMENT",
    searchText: blocks.map((entry) => entry.readable).join("\n"),
    ...overrides,
    blocks,
  };
}

describe("shared reader search", () => {
  it("shares filename, relative and absolute path matching with browser filters", () => {
    const guide = page({
      path: "/repo/docs/guides/page.mdx",
      relativePath: "docs/guides/page.mdx",
    });
    const archived = page({
      path: "/repo/docs/archive/page.mdx",
      relativePath: "docs/archive/page.mdx",
    });
    const pages = [guide, archived];
    for (const [query, expected] of [
      ["page.mdx", [guide.path, archived.path]],
      ["guides/page.mdx", [guide.path]],
      ["docs/guides/page.mdx", [guide.path]],
      ["./docs/guides/page.mdx", [guide.path]],
      ["  /REPO/DOCS/GUIDES/PAGE.MDX  ", [guide.path]],
      ["/other/docs/guides/page.mdx", []],
      ["./docs/guides/page.mdx SOURCE reference draft setup", [guide.path]],
      ["./docs/guides/page.mdx absent", []],
    ] as const) {
      const filters = { query, type: "reference", status: "draft", tag: "setup" };
      expect(
        browserFilterPages(pages, filters)
          .map((entry) => entry.path)
          .sort(),
      ).toEqual([...expected].sort());
      expect(
        searchPages(pages, filters)
          .hits.map((hit) => hit.document.path)
          .sort(),
      ).toEqual([...expected].sort());
    }
    const pathOnly = searchPages(pages, { query: "./docs/guides/page.mdx" });
    expect(pathOnly.hits[0]).toMatchObject({ score: 0, matches: [] });
    expect(
      searchPages(pages, { query: "./docs/guides/page.mdx source" }).hits[0]!.matches,
    ).toHaveLength(1);
  });

  it("shares browser matching with case-insensitive whitespace AND terms across fields", () => {
    const pages = [page(), page({ title: "Other", searchText: "irrelevant" })];
    const filters = { query: "  READER\tSOURCE \n", type: "", status: "", tag: "" };
    expect(browserFilterPages).toBe(filterPages);
    expect(filterPages(pages, filters)).toEqual([pages[0]]);
    expect(searchPages(pages, filters).hits.map((hit) => hit.document.path)).toEqual(
      filterPages(pages, filters).map((entry) => entry.path),
    );
    expect(searchPages(pages, { query: "reader absent" }).total).toBe(0);
    expect(filterPages(pages, { ...filters, query: " \t" })).toEqual(pages);
  });

  it("names the docs resource of a hit that has one", () => {
    const resource = { sourceRegistrationId: "team", name: "guides", sourcePath: "/repo" };
    const [hit] = searchPages([page({ resource })], { query: "reader" }).hits;
    expect(hit?.document.resource).toEqual(resource);
  });

  it("intersects exact metadata filters and admits metadata-only hits without source claims", () => {
    const entry = page({ blocks: [], searchText: "" });
    expect(
      searchPages([entry], {
        query: "reference draft setup",
        type: "reference",
        status: "draft",
        tag: "setup",
      }),
    ).toEqual({
      query: "reference draft setup",
      limit: 10,
      total: 1,
      truncated: false,
      hits: [
        {
          document: {
            path: entry.path,
            relativePath: entry.relativePath,
            title: entry.title,
            route: entry.route,
            metadata: entry.metadata,
          },
          score: 0,
          matches: [],
        },
      ],
    });
    for (const filter of [{ type: "Reference" }, { status: "done" }, { tag: "set" }]) {
      expect(searchPages([entry], { query: "reader", ...filter }).total).toBe(0);
    }
    expect(
      searchPages([page({ metadata: { title: "Reader guide", tags: [] } })], {
        query: "reader",
      }).total,
    ).toBe(1);
  });

  it("ranks title matches above headings above body, with code-unit path ties", () => {
    const pages = [
      page({ title: "Other", relativePath: "z.mdx", blocks: [block("needle")] }),
      page({ title: "Other", relativePath: "ä.mdx", blocks: [block("needle")] }),
      page({
        title: "Other",
        relativePath: "a.mdx",
        blocks: [block("needle", { kind: "heading" })],
      }),
      page({ title: "Needle", relativePath: "title.mdx", blocks: [] }),
      page({ title: "Other", relativePath: "Z.mdx", blocks: [block("needle")] }),
    ];
    const result = searchPages(pages, { query: "needle" });
    expect(result.hits.map((hit) => hit.document.relativePath)).toEqual([
      "title.mdx",
      "a.mdx",
      "Z.mdx",
      "z.mdx",
      "ä.mdx",
    ]);
    expect(result.hits[0]!.score).toBeGreaterThan(result.hits[1]!.score);
    expect(result.hits[1]!.score).toBeGreaterThan(result.hits[2]!.score);
    expect(searchPages([...pages].reverse(), { query: "needle" })).toEqual(result);
    expect(searchPages([pages[0]!, pages[0]!], { query: "needle" }).total).toBe(2);
  });

  it("counts pages before limiting and accepts the inclusive limit bounds", () => {
    const pages = Array.from({ length: 51 }, (_, index) => page({ relativePath: `${index}.mdx` }));
    // The docs search spec declares the same limits; the payload compiles this file without it.
    expect({ defaultSearchLimit, maximumSearchLimit, maximumSearchQueryLength }).toEqual({
      defaultSearchLimit: definitions.defaultSearchLimit,
      maximumSearchLimit: definitions.maximumSearchLimit,
      maximumSearchQueryLength: definitions.maximumSearchQueryLength,
    });
    expect(defaultSearchLimit).toBe(10);
    expect(maximumSearchLimit).toBe(50);
    expect(maximumSearchQueryLength).toBe(512);
    const result = searchPages(pages, { query: "  reader  ", limit: 1 });
    expect(result).toMatchObject({ query: "reader", limit: 1, total: 51, truncated: true });
    expect(result.hits).toHaveLength(1);
    expect(searchPages(pages, { query: "reader" }).hits).toHaveLength(10);
    expect(searchPages(pages, { query: "reader", limit: 50 }).hits).toHaveLength(50);
    expect(searchPages([], { query: "reader" })).toEqual({
      query: "reader",
      limit: 10,
      total: 0,
      truncated: false,
      hits: [],
    });
    expect(searchPages([page()], { query: "reader", limit: 1 }).truncated).toBe(false);
    expect(searchPages([page({ title: "x".repeat(512) })], { query: "x".repeat(512) }).total).toBe(
      1,
    );
  });

  it("rejects invalid programmatic query and limit bounds clearly", () => {
    for (const query of ["", " \n\t", "x".repeat(513)]) {
      expect(() => searchPages([], { query })).toThrow(/query.*1.*512/i);
    }
    for (const limit of [0, -1, 51, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => searchPages([], { query: "reader", limit })).toThrow(/limit.*integer.*1.*50/i);
    }
  });

  it("treats punctuation literally and uses locale-independent Unicode lowercase", () => {
    const pages = [page({ blocks: [block("ÉTÉ [a+b] Привет İSTANBUL")] })];
    expect(searchPages(pages, { query: "été [A+B] привет i̇stanbul" }).total).toBe(1);
    expect(searchPages(pages, { query: ".*" }).total).toBe(0);
    expect(searchPages(pages, { query: "[a+b] missing" }).total).toBe(0);
  });

  it("returns at most three distinct authored blocks with saved identities and contributor citations", () => {
    const first = block("needle from imported data", {
      contributors: [{ path: "/repo/data.ts", startLine: 2, endLine: 5, kind: "data" }],
    });
    const fragment = block("needle in fragment", {
      id: "fragment",
      source: { path: "/repo/fragment.mdx", startLine: 3, endLine: 3 },
      contributors: [{ path: "/repo/page.mdx", startLine: 9, endLine: 9 }],
    });
    const entry = page({
      blocks: [
        first,
        first,
        fragment,
        block("needle third", { id: "third" }),
        block("needle fourth", { id: "fourth" }),
      ],
    });
    const matches = searchPages([entry], { query: "needle" }).hits[0]!.matches;
    expect(matches).toEqual(
      [first, fragment, entry.blocks[3]!].map(
        ({ id, version, source, contributors, readable }) => ({
          id,
          version,
          source,
          contributors,
          excerpt: readable,
        }),
      ),
    );
    expect(JSON.stringify(searchPages([entry], { query: "needle" }))).not.toContain("PRIVATE");
    expect(entry.blocks).toHaveLength(5);
  });

  it("finds matching blocks for terms split across a page and prefers matching headings", () => {
    const entry = page({
      title: "Alpha",
      blocks: [
        block("beta body"),
        block("beta heading", { id: "heading", kind: "heading" }),
        block("unrelated", { id: "other" }),
      ],
    });
    expect(
      searchPages([entry], { query: "alpha beta" }).hits[0]!.matches.map((match) => match.id),
    ).toEqual(["heading", "/repo/page.mdx:6:8"]);
  });

  it("merges contributor citations when overlapping fragments share the same saved block", () => {
    const first = block("needle", {
      contributors: [{ path: "/repo/one.mdx", startLine: 2, endLine: 2 }],
    });
    const second = {
      ...first,
      contributors: [first.contributors[0]!, { path: "/repo/two.mdx", startLine: 4, endLine: 4 }],
    };
    const result = searchPages([page({ blocks: [first, second] })], { query: "needle" });
    expect(result.hits[0]!.matches).toHaveLength(1);
    expect(result.hits[0]!.matches[0]!.contributors).toEqual(second.contributors);
    expect(first.contributors).toHaveLength(1);
  });

  it("windows bounded excerpts around the first literal match, including Unicode expansion", () => {
    const texts = [
      "needle " + "x".repeat(700),
      "x".repeat(700) + " needle",
      "x".repeat(500) + " needle " + "y".repeat(500),
      "İ".repeat(700) + " needle " + "y".repeat(500),
    ];
    for (const text of texts) {
      const excerpt = searchPages([page({ blocks: [block(text)] })], { query: "needle" }).hits[0]!
        .matches[0]!.excerpt;
      expect(excerpt.length).toBeLessThanOrEqual(400);
      expect(excerpt).toContain("needle");
    }
    expect(
      searchPages([page({ blocks: [block("short needle")] })], { query: "needle" }).hits[0]!
        .matches[0]!.excerpt,
    ).toBe("short needle");
  });
});
