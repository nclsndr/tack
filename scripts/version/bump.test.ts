import { describe, expect, it } from "vitest";
import { isPlainVersion, nextVersion } from "./bump.ts";

describe("nextVersion", () => {
  it("computes the next plain 0.y.z version", () => {
    expect(nextVersion("0.1.0", "patch")).toBe("0.1.1");
    expect(nextVersion("0.1.9", "minor")).toBe("0.2.0");
    expect(nextVersion("0.1.4", "0.3.0")).toBe("0.3.0");
  });

  it("refuses values that are not plain 0.y.z", () => {
    for (const value of ["1.0.0", "0.1", "0.2.0-alpha.1", "major", "", "0.2.0+dev"])
      expect(() => nextVersion("0.1.0", value), value).toThrow(/0\.y\.z/);
  });
});

describe("isPlainVersion", () => {
  it("accepts 0.y.z only", () => {
    expect(isPlainVersion("0.10.0")).toBe(true);
    for (const value of ["1.0.0", "0.1", "0.1.0-exp.pr1.g2cc0baa", "0.01.0"])
      expect(isPlainVersion(value), value).toBe(false);
  });
});
