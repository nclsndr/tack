import { describe, expect, it } from "vitest";
import type { ReaderPage, ReaderProjectCorpus, SourceReference } from "../types.ts";
import type { ReaderBoot } from "./boot.ts";
import { applyDelta, bootDelta, sessionGeneration } from "./delta.ts";

const readerPage = (path: string, source: string, title = path): ReaderPage => ({
  id: path,
  path,
  relativePath: path,
  route: `/docs/${path}`,
  title,
  metadata: { title, tags: [] },
  blocks: [],
  imports: [],
  searchText: source,
  source,
});

const boot = (revision: string, pages: ReaderPage[]): ReaderBoot => ({
  projectRoot: "/Users/ada/app",
  project: { name: "app" },
  resources: [],
  checkout: null,
  pages,
  revision,
  token: "token",
  metadata: { types: [], statuses: [], tags: [] },
  archive: [],
});

describe("bootDelta", () => {
  it("sends only the pages that are new or changed, in the new order", () => {
    const kept = readerPage("a.md", "A");
    const before = boot("r1", [kept, readerPage("b.md", "B"), readerPage("c.md", "C")]);
    const after = boot("r2", [readerPage("d.md", "D"), kept, readerPage("b.md", "B2")]);

    const delta = bootDelta(before, after);

    expect(delta.since).toBe("r1");
    expect(delta.revision).toBe("r2");
    expect(delta.order).toEqual(["d.md", "a.md", "b.md"]);
    expect(delta.pages.map((item) => item.path)).toEqual(["d.md", "b.md"]);
  });

  it("leaves the order out when every path stays in its place", () => {
    const before = boot("r1", [readerPage("a.md", "A"), readerPage("b.md", "B")]);
    const after = boot("r2", [readerPage("a.md", "A"), readerPage("b.md", "B2")]);

    const delta = bootDelta(before, after);

    expect("order" in delta).toBe(false);
    expect(delta.pages.map((item) => item.path)).toEqual(["b.md"]);
  });

  it.each([
    ["a page is added", ["a.md", "b.md", "c.md"]],
    ["a page is removed", ["a.md"]],
    ["two pages swap places", ["b.md", "a.md"]],
  ])("sends the order when %s", (_case, paths) => {
    const before = boot("r1", [readerPage("a.md", "A"), readerPage("b.md", "B")]);
    const after = boot(
      "r2",
      paths.map((path) => readerPage(path, path === "c.md" ? "C" : path.charAt(0).toUpperCase())),
    );

    expect(bootDelta(before, after).order).toEqual(paths);
  });

  it("sends a page again when only its title changed", () => {
    const before = boot("r1", [readerPage("a.md", "A", "First")]);
    const after = boot("r2", [readerPage("a.md", "A", "Second")]);

    expect(bootDelta(before, after).pages.map((item) => item.title)).toEqual(["Second"]);
  });

  it("sends a page again when a cited fragment's lines moved", () => {
    const cited = (endLine: number): ReaderPage => ({
      ...readerPage("a.md", "A"),
      blocks: [
        {
          id: "a.md:1:1",
          kind: "code",
          readable: "x",
          raw: "x",
          version: "v1",
          source: { path: "a.md", startLine: 1, endLine: 1 },
          contributors: [{ path: "lib/x.ts", startLine: 1, endLine, kind: "fragment" }],
        },
      ],
    });

    expect(bootDelta(boot("r1", [cited(3)]), boot("r2", [cited(4)])).pages).toHaveLength(1);
  });
});

describe("sessionGeneration", () => {
  const corpus = (implementations?: SourceReference[]): ReaderProjectCorpus => ({
    pages: [
      {
        ...readerPage("a.md", "A"),
        blocks: [
          {
            id: "a.md:1:1",
            kind: "paragraph",
            readable: "x",
            raw: "x",
            version: "v1",
            source: { path: "a.md", startLine: 1, endLine: 1 },
            contributors: [],
            ...(implementations === undefined ? {} : { implementations }),
          },
        ],
      },
    ],
    resources: [],
    issues: [],
    complete: true,
  });

  /** A corpus whose one resource holds its page, as a loaded corpus does. */
  const loaded = (text: string, archive: string[]): ReaderProjectCorpus => {
    const page = readerPage("/source/docs/a.md", text);
    return {
      pages: [page],
      resources: [
        {
          resource: {
            sourceRegistrationId: "source",
            name: "docs",
            sourcePath: "/source",
            directoryPath: "/source/docs",
          },
          pages: [page],
          issues: [],
          settings: {
            sourceRoot: "/source",
            settingsPath: "/source/tack.yaml",
            content: [{ root: "/source/docs", include: ["**/*.md"], exclude: [] }],
            navigation: { archive },
            layouts: {},
            components: {},
            metadata: { types: [], statuses: [] },
          },
        },
      ],
      issues: [],
      complete: true,
    };
  };

  it("leaves out the pages a resource holds: their text is the revision's", () => {
    expect(sessionGeneration("s", loaded("Before", []))).toBe(
      sessionGeneration("s", loaded("After", [])),
    );
  });

  it("changes when a source's settings change", () => {
    expect(sessionGeneration("s", loaded("Same", ["/source/docs/old"]))).not.toBe(
      sessionGeneration("s", loaded("Same", [])),
    );
  });

  it("stays the same for the same settings and changes with the sources blocks cite", () => {
    expect(sessionGeneration("s", corpus())).toBe(sessionGeneration("s", corpus()));
    expect(
      sessionGeneration("s", corpus([{ path: "kit/a.tsx", startLine: 1, endLine: 9 }])),
    ).not.toBe(sessionGeneration("s", corpus()));
  });
});

describe("applyDelta", () => {
  it("rebuilds the next boot and keeps unchanged pages as they were", () => {
    const kept = readerPage("a.md", "A");
    const before = boot("r1", [kept, readerPage("b.md", "B")]);
    const after = boot("r2", [kept, readerPage("c.md", "C")]);

    const next = applyDelta(before, bootDelta(before, after));

    expect(next?.revision).toBe("r2");
    expect(next?.pages.map((item) => item.path)).toEqual(["a.md", "c.md"]);
    expect(next?.pages[0]).toBe(kept);
  });

  it("keeps the boot's order for a delta without one", () => {
    const first = readerPage("a.md", "A");
    const before = boot("r1", [first, readerPage("b.md", "B")]);
    const after = boot("r2", [first, readerPage("b.md", "B2")]);

    const next = applyDelta(before, bootDelta(before, after));

    expect(next?.pages.map((item) => item.source)).toEqual(["A", "B2"]);
    expect(next?.pages[0]).toBe(first);
  });

  it("refuses a delta without an order that names a page the boot does not hold", () => {
    const before = boot("r1", [readerPage("a.md", "A")]);

    expect(
      applyDelta(before, {
        since: "r1",
        revision: "r2",
        boot: before,
        pages: [readerPage("b.md", "B")],
      }),
    ).toBeUndefined();
  });

  it("refuses a delta computed from another revision", () => {
    const before = boot("r1", [readerPage("a.md", "A")]);
    const after = boot("r2", [readerPage("a.md", "A2")]);

    expect(applyDelta(boot("r0", []), bootDelta(before, after))).toBeUndefined();
  });
});
