import { describe, expect, it } from "vitest";
import type { ReaderBoot } from "../runtime.tsx";
import type { ReaderDocument, ReaderProjectCorpus, SourceReference } from "../types.ts";
import { applyDelta, bootDelta, isDelta, settingsGeneration } from "./delta.ts";

const document = (path: string, source: string, title = path): ReaderDocument => ({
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

const boot = (revision: string, documents: ReaderDocument[]): ReaderBoot => ({
  worktree: "/Users/ada/app",
  project: { name: "app" },
  resources: [],
  checkout: null,
  documents,
  revision,
  token: "token",
  metadata: { types: [], statuses: [], tags: [] },
  archive: [],
});

describe("bootDelta", () => {
  it("sends only the documents that are new or changed, in the new order", () => {
    const kept = document("a.md", "A");
    const before = boot("r1", [kept, document("b.md", "B"), document("c.md", "C")]);
    const after = boot("r2", [document("d.md", "D"), kept, document("b.md", "B2")]);

    const delta = bootDelta(before, after);

    expect(delta.since).toBe("r1");
    expect(delta.revision).toBe("r2");
    expect(delta.order).toEqual(["d.md", "a.md", "b.md"]);
    expect(delta.documents.map((item) => item.path)).toEqual(["d.md", "b.md"]);
  });

  it("leaves the order out when every path stays in its place", () => {
    const before = boot("r1", [document("a.md", "A"), document("b.md", "B")]);
    const after = boot("r2", [document("a.md", "A"), document("b.md", "B2")]);

    const delta = bootDelta(before, after);

    expect("order" in delta).toBe(false);
    expect(delta.documents.map((item) => item.path)).toEqual(["b.md"]);
  });

  it.each([
    ["a document is added", ["a.md", "b.md", "c.md"]],
    ["a document is removed", ["a.md"]],
    ["two documents swap places", ["b.md", "a.md"]],
  ])("sends the order when %s", (_case, paths) => {
    const before = boot("r1", [document("a.md", "A"), document("b.md", "B")]);
    const after = boot(
      "r2",
      paths.map((path) => document(path, path === "c.md" ? "C" : path.charAt(0).toUpperCase())),
    );

    expect(bootDelta(before, after).order).toEqual(paths);
  });

  it("sends a document again when only its title changed", () => {
    const before = boot("r1", [document("a.md", "A", "First")]);
    const after = boot("r2", [document("a.md", "A", "Second")]);

    expect(bootDelta(before, after).documents.map((item) => item.title)).toEqual(["Second"]);
  });

  it("sends a document again when a cited fragment's lines moved", () => {
    const cited = (endLine: number): ReaderDocument => ({
      ...document("a.md", "A"),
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

    expect(bootDelta(boot("r1", [cited(3)]), boot("r2", [cited(4)])).documents).toHaveLength(1);
  });
});

describe("settingsGeneration", () => {
  const corpus = (implementations?: SourceReference[]): ReaderProjectCorpus => ({
    documents: [
      {
        ...document("a.md", "A"),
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

  /** A corpus whose one resource holds its document, as a loaded corpus does. */
  const loaded = (text: string, archive: string[]): ReaderProjectCorpus => {
    const page = document("/source/docs/a.md", text);
    return {
      documents: [page],
      resources: [
        {
          resource: {
            sourceRegistrationId: "source",
            name: "docs",
            sourcePath: "/source",
            directoryPath: "/source/docs",
          },
          documents: [page],
          issues: [],
          config: {
            worktree: "/source",
            configPath: "/source/tack.yaml",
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

  it("leaves out the documents a resource holds: their text is the revision's", () => {
    expect(settingsGeneration("s", loaded("Before", []))).toBe(
      settingsGeneration("s", loaded("After", [])),
    );
  });

  it("changes when a source's settings change", () => {
    expect(settingsGeneration("s", loaded("Same", ["/source/docs/old"]))).not.toBe(
      settingsGeneration("s", loaded("Same", [])),
    );
  });

  it("stays the same for the same settings and changes with the sources blocks cite", () => {
    expect(settingsGeneration("s", corpus())).toBe(settingsGeneration("s", corpus()));
    expect(
      settingsGeneration("s", corpus([{ path: "kit/a.tsx", startLine: 1, endLine: 9 }])),
    ).not.toBe(settingsGeneration("s", corpus()));
  });
});

describe("applyDelta", () => {
  it("rebuilds the next boot and keeps unchanged documents as they were", () => {
    const kept = document("a.md", "A");
    const before = boot("r1", [kept, document("b.md", "B")]);
    const after = boot("r2", [kept, document("c.md", "C")]);

    const next = applyDelta(before, bootDelta(before, after));

    expect(next?.revision).toBe("r2");
    expect(next?.documents.map((item) => item.path)).toEqual(["a.md", "c.md"]);
    expect(next?.documents[0]).toBe(kept);
  });

  it("keeps the boot's order for a delta without one", () => {
    const first = document("a.md", "A");
    const before = boot("r1", [first, document("b.md", "B")]);
    const after = boot("r2", [first, document("b.md", "B2")]);

    const next = applyDelta(before, bootDelta(before, after));

    expect(next?.documents.map((item) => item.source)).toEqual(["A", "B2"]);
    expect(next?.documents[0]).toBe(first);
  });

  it("refuses a delta without an order that names a document the boot does not hold", () => {
    const before = boot("r1", [document("a.md", "A")]);

    expect(
      applyDelta(before, {
        since: "r1",
        revision: "r2",
        boot: before,
        documents: [document("b.md", "B")],
      }),
    ).toBeUndefined();
  });

  it("refuses a delta computed from another revision", () => {
    const before = boot("r1", [document("a.md", "A")]);
    const after = boot("r2", [document("a.md", "A2")]);

    expect(applyDelta(boot("r0", []), bootDelta(before, after))).toBeUndefined();
  });
});

describe("isDelta", () => {
  const delta = { since: "r1", revision: "r2", boot: {}, documents: [] };

  it.each([
    ["accepts a delta without an order", true, delta],
    ["accepts a delta with an order", true, { ...delta, order: ["a.md"] }],
    ["refuses an order that is not a list", false, { ...delta, order: "a.md" }],
    ["refuses a delta without documents", false, { ...delta, documents: undefined }],
    ["refuses a delta without a boot", false, { ...delta, boot: null }],
    ["refuses a revision that is not text", false, { ...delta, revision: 2 }],
    ["refuses a value that is no object", false, "delta"],
  ])("%s", (_case, expected, value) => {
    expect(isDelta(value)).toBe(expected);
  });
});
