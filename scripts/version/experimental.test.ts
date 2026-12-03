import { describe, expect, it } from "vitest";
import { experimentalVersion, experimentalVersionPattern } from "./experimental.ts";

const sha = "2cc0baaa09f41ad3c5a8d2f3f0a1b2c3d4e5f607";

describe("experimentalVersion", () => {
  it("marks the next patch with the pull request and the head commit", () => {
    expect(experimentalVersion("0.1.0", 140, sha)).toBe("0.1.1-exp.pr140.g2cc0baa");
  });

  it("stays a valid identifier when the short commit is all digits with a leading zero", () => {
    expect(experimentalVersion("0.1.9", 7, "0123456789".repeat(4))).toBe("0.1.10-exp.pr7.g0123456");
  });

  it("refuses a number or a commit it cannot stamp", () => {
    expect(() => experimentalVersion("0.1.0", 0, sha)).toThrow("pull request");
    expect(() => experimentalVersion("0.1.0", 140, "2cc0ba")).toThrow("commit");
    expect(() => experimentalVersion("0.1.0", 140, sha.toUpperCase())).toThrow("commit");
  });

  it("matches only what its pattern accepts", () => {
    expect(experimentalVersionPattern.test(experimentalVersion("0.1.0", 140, sha))).toBe(true);
    for (const version of [
      "0.1.1",
      "0.1.1-exp",
      "0.1.1-exp.pr140.gXYZ1234",
      "0.1.1-alpha.pr1.g2cc0baa",
      "1.0.0-exp.pr1.g2cc0baa",
    ])
      expect(experimentalVersionPattern.test(version), version).toBe(false);
  });
});
