import { describe, expect, it } from "vitest";
import { pageAt, pageRoute, servesRoute, skippedPages } from "./page-route.ts";

const pages = [
  { route: "/docs/personal-brain/tack/guide" },
  { route: "/docs/personal-brain/tack/index" },
  { route: "/docs/personal-brain/tack/specs/index" },
];

describe("pageAt", () => {
  it("finds a page by its route", () => {
    expect(pageAt(pages, "/docs/personal-brain/tack/guide")).toBe(pages[0]);
  });

  it("finds an index page at the folder path Rspress serves it under", () => {
    expect(pageAt(pages, "/docs/personal-brain/tack/")).toBe(pages[1]);
    expect(pageAt(pages, "/docs/personal-brain/tack/specs/")).toBe(pages[2]);
    expect(pageAt(pages, "/docs/personal-brain/tack/index")).toBe(pages[1]);
    expect(pageAt(pages, "/docs/personal-brain/tack/specs")).toBe(pages[2]);
  });

  it("opens the first page at the root, and none at an unknown path", () => {
    expect(pageAt(pages, "/")).toBe(pages[0]);
    expect(pageAt(pages, "/docs/personal-brain/tack/missing")).toBeUndefined();
  });
});

describe("pageRoute", () => {
  const resource = { sourceRegistrationId: "personal-brain", name: "tack" };

  it.each([
    ["a Markdown page", "guide.md", "/docs/personal-brain/tack/guide"],
    ["an MDX page in a folder", "specs/reader.mdx", "/docs/personal-brain/tack/specs/reader"],
    ["an index page", "specs/index.md", "/docs/personal-brain/tack/specs/index"],
    ["a name with a dot", "notes/v1.2.md", "/docs/personal-brain/tack/notes/v1.2"],
  ])("routes %s under its resource", (_case, relativePath, route) => {
    expect(pageRoute(resource, relativePath)).toBe(route);
  });

  it("gives the route that pageAt finds the page by", () => {
    const page = { route: pageRoute(resource, "specs/index.mdx") };

    expect(pageAt([page], "/docs/personal-brain/tack/specs/")).toBe(page);
  });
});

describe("skippedPages", () => {
  const tack = {
    sourceRegistrationId: "personal-brain",
    name: "tack",
    directoryPath: "/Users/ada/brain/docs",
  };
  const issue = {
    resource: { sourceRegistrationId: "personal-brain", name: "tack" },
    sourcePath: "/Users/ada/brain",
    code: "document-load",
    path: "/Users/ada/brain/docs/specs/index.mdx",
    message: "/Users/ada/brain/docs/specs/index.mdx:3: imported source ./gone.ts cannot be read.",
  };

  it("gives a skipped page the route it gets once it loads, with why it was skipped", () => {
    const skipped = skippedPages([{ ...tack, name: "other" }, tack], [issue]);

    expect(skipped).toEqual([
      { path: issue.path, route: pageRoute(tack, "specs/index.mdx"), message: issue.message },
    ]);
    expect(pageAt(skipped, "/docs/personal-brain/tack/specs")).toBe(skipped[0]);
  });

  it("names no page for an unavailable resource, or one no resource holds", () => {
    const { path: _path, ...unavailable } = issue;

    expect(skippedPages([tack], [unavailable])).toEqual([]);
    expect(skippedPages([], [issue])).toEqual([]);
    expect(skippedPages([{ ...tack, directoryPath: "/Users/ada/brain/doc" }], [issue])).toEqual([]);
  });
});

describe("servesRoute", () => {
  it("serves the root and every route a page resolves at, and no other", () => {
    expect(servesRoute(pages, "/")).toBe(true);
    expect(servesRoute([], "/")).toBe(true);
    expect(servesRoute(pages, "/docs/personal-brain/tack/specs/")).toBe(true);
    expect(servesRoute(pages, "/docs/personal-brain/tack/missing")).toBe(false);
    expect(servesRoute(pages, "/handbook/oncall")).toBe(false);
  });
});
