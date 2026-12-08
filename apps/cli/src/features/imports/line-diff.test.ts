import { describe, expect, it } from "vitest";
import { unifiedDiff } from "./line-diff.ts";

const numbered = (count: number, prefix = "line") =>
  Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`);

describe("unifiedDiff", () => {
  it.each([
    ["equal texts", "a\nb\n", "a\nb\n", []],
    [
      "a changed line, with its context",
      "a\nb\nc\n",
      "a\nB\nc\n",
      ["@@ -1,3 +1,3 @@", " a", "-b", "+B", " c"],
    ],
    ["a new file", "", "x\n", ["@@ -0,0 +1 @@", "+x"]],
    ["a final newline alone, which it does not show", "a\n", "a", []],
    ["a removed file", "x\n", "", ["@@ -1 +0,0 @@", "-x"]],
    [
      "two changes far apart, as two hunks",
      `${numbered(10).join("\n")}\n`,
      `${["LINE 1", ...numbered(10).slice(1, 9), "LINE 10"].join("\n")}\n`,
      [
        "@@ -1,4 +1,4 @@",
        "-line 1",
        "+LINE 1",
        " line 2",
        " line 3",
        " line 4",
        "@@ -7,4 +7,4 @@",
        " line 7",
        " line 8",
        " line 9",
        "-line 10",
        "+LINE 10",
      ],
    ],
  ] as const)("diffs %s", (_, before, after, expected) => {
    expect(unifiedDiff(before, after)).toEqual(expected);
  });

  it("replaces a text too large to align whole", () => {
    const lines = unifiedDiff(numbered(2001).join("\n"), numbered(2001, "other").join("\n"));
    expect(lines[0]).toBe("@@ -1,2001 +1,2001 @@");
    expect(lines).toHaveLength(4003);
    expect(lines[1]).toBe("-line 1");
    expect(lines[2002]).toBe("+other 1");
  });
});
