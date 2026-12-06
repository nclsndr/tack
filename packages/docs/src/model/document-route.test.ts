import { describe, expect, it } from "vitest";
import { documentAt, documentRoute, servesRoute } from "./document-route.ts";

const documents = [
  { route: "/docs/personal-brain/tack/guide" },
  { route: "/docs/personal-brain/tack/index" },
  { route: "/docs/personal-brain/tack/specs/index" },
];

describe("documentAt", () => {
  it("finds a document by its route", () => {
    expect(documentAt(documents, "/docs/personal-brain/tack/guide")).toBe(documents[0]);
  });

  it("finds an index document at the folder path Rspress serves it under", () => {
    expect(documentAt(documents, "/docs/personal-brain/tack/")).toBe(documents[1]);
    expect(documentAt(documents, "/docs/personal-brain/tack/specs/")).toBe(documents[2]);
    expect(documentAt(documents, "/docs/personal-brain/tack/index")).toBe(documents[1]);
    expect(documentAt(documents, "/docs/personal-brain/tack/specs")).toBe(documents[2]);
  });

  it("opens the first document at the root, and none at an unknown path", () => {
    expect(documentAt(documents, "/")).toBe(documents[0]);
    expect(documentAt(documents, "/docs/personal-brain/tack/missing")).toBeUndefined();
  });
});

describe("documentRoute", () => {
  const resource = { sourceRegistrationId: "personal-brain", name: "tack" };

  it.each([
    ["a Markdown page", "guide.md", "/docs/personal-brain/tack/guide"],
    ["an MDX page in a folder", "specs/reader.mdx", "/docs/personal-brain/tack/specs/reader"],
    ["an index page", "specs/index.md", "/docs/personal-brain/tack/specs/index"],
    ["a name with a dot", "notes/v1.2.md", "/docs/personal-brain/tack/notes/v1.2"],
  ])("routes %s under its resource", (_case, relativePath, route) => {
    expect(documentRoute(resource, relativePath)).toBe(route);
  });

  it("gives the route that documentAt finds the page by", () => {
    const page = { route: documentRoute(resource, "specs/index.mdx") };

    expect(documentAt([page], "/docs/personal-brain/tack/specs/")).toBe(page);
  });
});

describe("servesRoute", () => {
  it("serves the root and every route a document resolves at, and no other", () => {
    expect(servesRoute(documents, "/")).toBe(true);
    expect(servesRoute([], "/")).toBe(true);
    expect(servesRoute(documents, "/docs/personal-brain/tack/specs/")).toBe(true);
    expect(servesRoute(documents, "/docs/personal-brain/tack/missing")).toBe(false);
    expect(servesRoute(documents, "/handbook/oncall")).toBe(false);
  });
});
