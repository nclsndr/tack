import { describe, expect, it } from "vitest";
import type { ReaderPage } from "../types.ts";
import type { ReaderBoot } from "./boot.ts";
import { searchTexts, slimBoot, viewBoot } from "./slim.ts";

const page = (path: string): ReaderPage => ({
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
  projectRoot: "/Users/ada/app",
  project: { name: "app" },
  resources: [],
  checkout: null,
  pages: [page("a.md"), page("b.md")],
  revision: "r1",
  token: "token",
  metadata: { types: [], statuses: [], tags: [] },
  archive: [],
};

describe("slim corpus", () => {
  it("leaves out blocks, source and search text, and keeps what the index shows", () => {
    const slim = slimBoot(boot);
    expect(slim.pages.map((item) => [item.blocks, item.source, item.searchText])).toEqual([
      [[], "", ""],
      [[], "", ""],
    ]);
    expect(slim.pages.map((item) => item.title)).toEqual(["a.md", "b.md"]);
  });

  it("renders a page whole once its details are loaded, and searchable once texts are", () => {
    const slim = slimBoot(boot);
    const whole = page("a.md");
    const view = viewBoot(slim, new Map([["a.md", whole]]), searchTexts(boot));
    expect(view.pages[0]).toBe(whole);
    expect(view.pages[1]?.searchText).toBe("words of b.md");
    expect(view.pages[1]?.blocks).toEqual([]);
  });
});
