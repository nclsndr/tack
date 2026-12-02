import { describe, expect, it } from "vitest";
import {
  extensionNeededPayload,
  extensionNeedText,
  extensionNeeds,
  extensionNeedsOf,
  sourceExtensionNeeds,
} from "./extension-need.ts";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const entry = (kind: "skill" | "docs" | "script", source: string) => ({
  address: { kind, sourceRegistrationId: source },
});

describe("extensionNeedsOf", () => {
  it("names each off extension whose kinds a source declares, with the sources and kinds sorted", () => {
    expect(
      extensionNeedsOf(
        [
          { source: "team", kind: "docs" },
          { source: "me", kind: "docs" },
          { source: "team", kind: "docs" },
          { source: "team", kind: "script" },
          { source: "team", kind: "skill" },
        ],
        [],
      ),
    ).toEqual([
      { extension: "docs", sources: ["me", "team"], kinds: ["docs"] },
      { extension: "scripts", sources: ["team"], kinds: ["scripts"] },
    ]);
  });

  it("needs nothing for an extension that is on, or for the core's kinds", () => {
    expect(
      extensionNeedsOf(
        [
          { source: "team", kind: "docs" },
          { source: "team", kind: "skill" },
          { source: "team", kind: "command" },
        ],
        ["docs"],
      ),
    ).toEqual([]);
  });
});

describe("extensionNeeds", () => {
  it("names a source by its label, or by its registration ID without one", () => {
    const catalog = {
      entries: [entry("docs", id(1)), entry("docs", id(2)), entry("skill", id(3))],
      sources: [{ registration: { id: id(1) }, label: "team" }, { registration: { id: id(2) } }],
    };
    expect(extensionNeeds(catalog, ["scripts"])).toEqual([
      { extension: "docs", sources: [id(2), "team"], kinds: ["docs"] },
    ]);
  });
});

describe("sourceExtensionNeeds", () => {
  it("reads one source's needs from the resources its check counted", () => {
    const counts = { skill: 2, command: 0, context: 0, script: 1, docs: 0 };
    expect(sourceExtensionNeeds("team", counts, [])).toEqual([
      { extension: "scripts", sources: ["team"], kinds: ["scripts"] },
    ]);
    expect(sourceExtensionNeeds("team", counts, ["scripts"])).toEqual([]);
  });
});

describe("the need's words", () => {
  it.each([
    [
      ["team"],
      "Source team declares docs, which the docs extension handles, and it is off on this machine. Run tack extension enable docs to use them.",
    ],
    [
      ["me", "team"],
      "Sources me, team declare docs, which the docs extension handles, and it is off on this machine. Run tack extension enable docs to use them.",
    ],
  ] as const)("say who declares what for %j, and the command", (sources, text) => {
    expect(extensionNeedText({ extension: "docs", sources, kinds: ["docs"] })).toBe(text);
  });

  it("give init the command as argv", () => {
    expect(
      extensionNeededPayload({ extension: "docs", sources: ["team"], kinds: ["docs"] }),
    ).toEqual({
      extension: "docs",
      sources: ["team"],
      kinds: ["docs"],
      command: ["tack", "extension", "enable", "docs"],
    });
  });
});
