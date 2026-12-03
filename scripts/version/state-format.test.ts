import { describe, expect, it } from "vitest";
import { stateFormatVersionProblems } from "./state-format.ts";

describe("stateFormatVersionProblems", () => {
  it("accepts a format at or after its milestone's minor", () => {
    expect(stateFormatVersionProblems(1, "0.1.0")).toEqual([]);
    expect(stateFormatVersionProblems(1, "0.4.2")).toEqual([]);
  });

  it("refuses a format before its milestone, an unknown format and a version that is not plain", () => {
    expect(stateFormatVersionProblems(1, "0.0.9").join("\n")).toContain("requires minor version 1");
    expect(stateFormatVersionProblems(3, "0.1.99").join("\n")).toContain(
      "no minor-version milestone",
    );
    expect(stateFormatVersionProblems(1, "0.1.0-exp.pr1.g2cc0baa").join("\n")).toContain(
      "plain 0.y.z",
    );
  });
});
