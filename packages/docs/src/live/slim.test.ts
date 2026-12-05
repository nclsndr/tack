import { describe, expect, it } from "vitest";
import type { ReaderBoot } from "../runtime.tsx";
import type { ReaderDocument } from "../types.ts";
import { searchTexts, slimBoot, viewBoot } from "./slim.ts";

const document = (path: string): ReaderDocument => ({
  id: path,
  path,
  relativePath: path,
  route: `/docs/${path}`,
  title: path,
  metadata: { title: path, tags: [] },
  blocks: [
    {
      id: `${path}:1:1`,
      kind: "paragraph",
      readable: "Body",
      raw: "Body",
      version: "v1",
      source: { path, startLine: 1, endLine: 1 },
      contributors: [],
    },
  ],
  imports: [],
  searchText: `words of ${path}`,
  source: "Body\n",
});

const boot: ReaderBoot = {
  worktree: "/Users/ada/app",
  project: { name: "app" },
  resources: [],
  checkout: null,
  documents: [document("a.md"), document("b.md")],
  revision: "r1",
  token: "token",
  metadata: { types: [], statuses: [], tags: [] },
  presets: {},
  archive: [],
};

describe("slim corpus", () => {
  it("leaves out blocks, source and search text, and keeps what the index shows", () => {
    const slim = slimBoot(boot);
    expect(slim.documents.map((item) => [item.blocks, item.source, item.searchText])).toEqual([
      [[], "", ""],
      [[], "", ""],
    ]);
    expect(slim.documents.map((item) => item.title)).toEqual(["a.md", "b.md"]);
  });

  it("renders a document whole once its details are loaded, and searchable once texts are", () => {
    const slim = slimBoot(boot);
    const whole = document("a.md");
    const view = viewBoot(slim, new Map([["a.md", whole]]), searchTexts(boot));
    expect(view.documents[0]).toBe(whole);
    expect(view.documents[1]?.searchText).toBe("words of b.md");
    expect(view.documents[1]?.blocks).toEqual([]);
  });
});
