import { describe, expect, it } from "vitest";
import type { ReaderBoot } from "../runtime.tsx";
import type { ReaderDocument } from "../types.ts";
import { applyDelta, bootDelta } from "./delta.ts";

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
  presets: {},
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

  it("sends a document again when only its title changed", () => {
    const before = boot("r1", [document("a.md", "A", "First")]);
    const after = boot("r2", [document("a.md", "A", "Second")]);

    expect(bootDelta(before, after).documents.map((item) => item.title)).toEqual(["Second"]);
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

  it("refuses a delta computed from another revision", () => {
    const before = boot("r1", [document("a.md", "A")]);
    const after = boot("r2", [document("a.md", "A2")]);

    expect(applyDelta(boot("r0", []), bootDelta(before, after))).toBeUndefined();
  });
});
