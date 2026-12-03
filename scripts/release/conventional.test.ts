import { describe, expect, it } from "vitest";
import { parseTitle } from "./conventional.ts";

describe("parseTitle", () => {
  it("reads the type, scope, breaking mark and summary", () => {
    expect(parseTitle("feat(cli)!: drop a flag (#3)")).toEqual({
      type: "feat",
      scope: "cli",
      breaking: true,
      summary: "drop a flag (#3)",
    });
    expect(parseTitle("fix: keep links")).toMatchObject({ scope: undefined, breaking: false });
  });

  it("leaves out a title of another form, such as an exclamation mark in prose", () => {
    for (const title of ["say no!", "Merge branch main", "docs say more", "feat :x"])
      expect(parseTitle(title), title).toBeUndefined();
  });
});
