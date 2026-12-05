import { describe, expect, it } from "vitest";
import { docsAvailability, unavailableDocsMessage } from "./docs-availability.ts";

const handbook = { sourceRegistrationId: "00000000-0000-4000-8000-000000000001", name: "handbook" };
const guide = { sourceRegistrationId: "00000000-0000-4000-8000-000000000002", name: "guide" };
const otherHandbook = { ...handbook, sourceRegistrationId: "00000000-0000-4000-8000-000000000003" };

const resolvedOf = (resource: typeof handbook) => ({
  ...resource,
  sourcePath: "/src",
  directoryPath: "/src/notes",
});

const issueOf = (resource: typeof handbook, code: string, path?: string) => ({
  resource,
  sourcePath: "/src",
  code,
  message: `${code} of ${resource.name}`,
  ...(path === undefined ? {} : { path }),
});

describe("docsAvailability", () => {
  it("keeps a resource that resolves but does not load as one attachment, with its cause", () => {
    const failure = issueOf(handbook, "resource-load");
    const availability = docsAvailability({
      resources: [resolvedOf(handbook), resolvedOf(guide)],
      issues: [failure],
    });
    expect(availability.resolved).toEqual([
      { resource: resolvedOf(handbook), causes: [failure] },
      { resource: resolvedOf(guide), causes: [] },
    ]);
    expect(availability.unresolved).toEqual([]);
    expect(availability.unavailable).toEqual([resolvedOf(handbook)]);
    expect(availability.attached).toBe(2);
  });

  it("counts an attachment that does not resolve once, however many issues name it", () => {
    const availability = docsAvailability({
      resources: [resolvedOf(otherHandbook)],
      issues: [
        issueOf(handbook, "docs-resource-unavailable"),
        issueOf(handbook, "source-unavailable"),
      ],
    });
    expect(availability.unresolved).toHaveLength(2);
    expect(availability.unavailable).toEqual([handbook]);
    expect(availability.attached).toBe(2);
  });

  it("keeps a document's issue apart from its resource, which still loads", () => {
    const document = issueOf(handbook, "document-load", "intro.md");
    const availability = docsAvailability({
      resources: [resolvedOf(handbook)],
      issues: [document],
    });
    expect(availability.resolved).toEqual([{ resource: resolvedOf(handbook), causes: [] }]);
    expect(availability.unavailable).toEqual([]);
    expect(availability.documentIssues).toEqual([document]);
  });
});

describe("unavailableDocsMessage", () => {
  it.each([
    [
      "one resource",
      [issueOf(handbook, "resource-load"), issueOf(handbook, "resource-load")],
      "1 attached docs resource does not load: handbook.",
    ],
    [
      "several resources",
      [issueOf(handbook, "resource-load"), issueOf(guide, "docs-resource-unavailable")],
      "2 attached docs resources do not load: handbook, guide.",
    ],
    ["one document", [issueOf(guide, "document-load", "intro.md")], "1 document does not load."],
    [
      "a resource and documents",
      [
        issueOf(handbook, "resource-load"),
        issueOf(guide, "document-load", "intro.md"),
        issueOf(guide, "document-load", "setup.md"),
      ],
      "1 attached docs resource does not load: handbook. 2 documents do not load.",
    ],
  ])("names what does not load for %s", (_case, issues, message) => {
    expect(
      unavailableDocsMessage({ resources: [resolvedOf(handbook), resolvedOf(guide)], issues }),
    ).toBe(message);
  });
});
