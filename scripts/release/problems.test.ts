import { describe, expect, it } from "vitest";
import {
  breakingProblem,
  isReleaseBranch,
  readBump,
  type ReleaseFacts,
  releaseProblems,
} from "./problems.ts";

const facts: ReleaseFacts = {
  bump: "patch",
  current: "0.1.0",
  target: "0.1.1",
  tags: ["v0.1.0"],
  published: ["0.0.0", "0.1.0"],
  openReleaseBranches: [],
  publishing: false,
  titles: ["fix(cli): keep links", "docs: say more"],
};

describe("releaseProblems", () => {
  it("accepts a bump with nothing in the way", () => {
    expect(releaseProblems(facts)).toEqual([]);
  });

  it.each<[string, Partial<ReleaseFacts>, string]>([
    ["the target tag exists", { tags: ["v0.1.0", "v0.1.1"] }, "v0.1.1 already exists"],
    ["npm has the version", { published: ["0.1.1"] }, "already on npm"],
    [
      "another release PR is open",
      { openReleaseBranches: ["chore/release-v0.1.2"] },
      "open release pull request",
    ],
    ["a publish run is in progress", { publishing: true }, "publish run"],
    ["the branch's version was never tagged", { tags: [] }, "v0.1.0 has no tag"],
    ["a patch would hide a breaking change", { titles: ["feat(cli)!: drop a flag"] }, "breaking"],
    ["current is asked again", { bump: "current", target: "0.1.0" }, "only for the first release"],
  ])("refuses when %s", (_, change, message) => {
    expect(releaseProblems({ ...facts, ...change }).join("\n")).toContain(message);
  });

  it("reuses an open pull request for the same version", () => {
    expect(releaseProblems({ ...facts, openReleaseBranches: ["chore/release-v0.1.1"] })).toEqual(
      [],
    );
  });

  it("lets a breaking change through a minor bump", () => {
    expect(
      releaseProblems({
        ...facts,
        bump: "minor",
        target: "0.2.0",
        titles: ["feat(cli)!: drop a flag"],
      }),
    ).toEqual([]);
  });

  it("accepts the first release of the version the manifests state", () => {
    expect(
      releaseProblems({
        ...facts,
        bump: "current",
        target: "0.1.0",
        tags: [],
        published: ["0.0.0"],
      }),
    ).toEqual([]);
  });
});

describe("breakingProblem", () => {
  it("reports the first breaking subject under a patch, not a lookalike", () => {
    expect(breakingProblem("patch", ["docs: say no!", "feat!: drop a flag"])).toContain(
      "feat!: drop a flag",
    );
    expect(breakingProblem("patch", ["docs: say no!"])).toBeUndefined();
    expect(breakingProblem("minor", ["feat!: drop a flag"])).toBeUndefined();
  });
});

describe("readBump", () => {
  it("reads the first word of a workflow input", () => {
    expect(readBump("patch (non-breaking)")).toBe("patch");
    expect(readBump("current (first release)")).toBe("current");
  });

  it("refuses a bump no release takes", () => {
    for (const input of ["major", "", "Patch"])
      expect(() => readBump(input), input).toThrow("not current");
  });
});

describe("isReleaseBranch", () => {
  it("accepts only the branch a release opens", () => {
    expect(isReleaseBranch("chore/release-v0.1.1")).toBe(true);
    for (const branch of ["chore/release-v1.0.0", "chore/release-v0.1", "feat/release-v0.1.1"])
      expect(isReleaseBranch(branch), branch).toBe(false);
  });
});
