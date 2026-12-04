import { describe, expect, it } from "vitest";
import { parseSourceTarget } from "./target.ts";

const id = "00000000-0000-4000-8000-000000000001";

describe("the target grammar", () => {
  it.each([
    ".",
    "..",
    "./tools",
    "../tools",
    "/sources/tools",
    "sources/tools",
    "~/agent-setup",
    ".hidden",
    "ci.yaml",
    "ci.yml",
    "page.md",
    "page.mdx",
    "ci.tar.gz",
    "tools/profiles/ci.yaml",
  ])("reads %s as a path, by its spelling alone", (spelling) => {
    expect(parseSourceTarget(spelling)).toEqual({ _tag: "path", path: spelling });
  });

  it("reads a registration ID as that registration", () => {
    expect(parseSourceTarget(id)).toEqual({ _tag: "registration", id });
  });

  it("reads any other word as a reference to a source label", () => {
    expect(parseSourceTarget("tools")).toEqual({ _tag: "reference", label: "tools" });
    expect(parseSourceTarget("team-tools-2")).toEqual({ _tag: "reference", label: "team-tools-2" });
  });

  it("reads label:name as a reference to what a source holds", () => {
    expect(parseSourceTarget("tools:ci")).toEqual({
      _tag: "reference",
      label: "tools",
      name: "ci",
    });
    expect(parseSourceTarget(`${id}:ci`)).toEqual({ _tag: "reference", label: id, name: "ci" });
  });
});
