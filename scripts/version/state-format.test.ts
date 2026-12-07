import { describe, expect, it } from "vitest";
import { stateFormatReleaseProblems, stateFormatVersionProblems } from "./state-format.ts";

describe("stateFormatVersionProblems", () => {
  it("accepts the newest format from one minor before its milestone", () => {
    expect(stateFormatVersionProblems(2, "0.2.0")).toEqual([]);
    expect(stateFormatVersionProblems(2, "0.3.0")).toEqual([]);
    expect(stateFormatVersionProblems(2, "0.4.2")).toEqual([]);
  });

  it("refuses a format two minors ahead, an older or unknown format and a version that is not plain", () => {
    expect(stateFormatVersionProblems(2, "0.1.9").join("\n")).toContain(
      "ships in minor version 3, more than one minor release after 0.1.9",
    );
    expect(stateFormatVersionProblems(1, "0.4.2").join("\n")).toContain(
      "State format 2 has a milestone, but this release writes format 1.",
    );
    expect(stateFormatVersionProblems(3, "0.1.99").join("\n")).toContain(
      "no minor-version milestone",
    );
    expect(stateFormatVersionProblems(2, "0.3.0-exp.pr1.g2cc0baa").join("\n")).toContain(
      "plain 0.y.z",
    );
  });
});

describe("stateFormatReleaseProblems", () => {
  it("refuses a release below the newest format's minor, and accepts one at or above it", () => {
    expect(stateFormatReleaseProblems("0.2.1")).toEqual([
      "State format 2 ships in minor version 3: 0.2.1 is below it. Choose minor.",
    ]);
    expect(stateFormatReleaseProblems("0.3.0")).toEqual([]);
    expect(stateFormatReleaseProblems("0.3.1")).toEqual([]);
  });
});
