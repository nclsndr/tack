import { describe, expect, it } from "vitest";
import { packageManifest, packageVersion, runtimeDependencies } from "./manifest.ts";

describe("packageManifest", () => {
  const manifest = packageManifest({ name: "@tackup/cli" }, "0.1.0");

  it("names the repository exactly as npm trusted publishing compares it", () => {
    expect(manifest["repository"]).toEqual({
      type: "git",
      url: "git+https://github.com/nclsndr/tack.git",
    });
  });

  it("publishes publicly, with no dist-tag of its own", () => {
    expect(manifest["publishConfig"]).toEqual({ access: "public" });
  });

  it("keeps the package's own fields and states the version and the Node floor", () => {
    expect(manifest).toMatchObject({
      name: "@tackup/cli",
      version: "0.1.0",
      engines: { node: ">=22.23" },
    });
  });
});

describe("packageVersion", () => {
  it("is the checkout's version unless a build asks for an Experimental one", () => {
    expect(packageVersion("0.1.0", undefined)).toBe("0.1.0");
    expect(packageVersion("0.1.0", "0.1.1-exp.pr140.g2cc0baa")).toBe("0.1.1-exp.pr140.g2cc0baa");
  });

  it("refuses any other override", () => {
    for (const override of ["", "0.1.1", "latest", "0.1.1-alpha.1"])
      expect(() => packageVersion("0.1.0", override), override).toThrow("TACK_PACKAGE_VERSION");
  });
});

describe("runtimeDependencies", () => {
  it("names none when the manifest lists none", () => {
    expect(runtimeDependencies({ name: "@tackup/cli", dependencies: {} })).toEqual([]);
    expect(runtimeDependencies({ devDependencies: { esbuild: "0.25.12" } })).toEqual([]);
  });

  it.each([
    { dependencies: { effect: "4.1.5" } },
    { optionalDependencies: { effect: "4.1.5" } },
    { peerDependencies: { effect: "4.1.5" } },
    { bundleDependencies: ["effect"] },
    { bundledDependencies: ["effect"] },
  ])("names what an install of %j brings", (manifest) => {
    expect(runtimeDependencies(manifest)).toEqual(["effect"]);
  });
});
