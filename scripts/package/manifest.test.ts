import { describe, expect, it } from "vitest";
import { packageManifest, packageVersion, runtimeDependencies } from "./manifest.ts";

describe("packageManifest", () => {
  const manifest = packageManifest("cli", { name: "@tackup/cli" }, "0.1.0");

  it.each([
    ["cli", "apps/cli", "https://tackup.dev"],
    ["docs", "packages/reader", "https://tackup.dev/docs/reference/docs"],
  ] as const)(
    "links %s to its folder, its site, its issues and its author",
    (id, directory, homepage) => {
      expect(packageManifest(id, {}, "0.1.0")).toMatchObject({
        // npm trusted publishing compares the URL with the repository, byte for byte.
        repository: { type: "git", url: "git+https://github.com/nclsndr/tack.git", directory },
        homepage,
        bugs: { url: "https://github.com/nclsndr/tack/issues" },
        author: { name: "nclsndr", url: "https://github.com/nclsndr" },
        license: "MIT",
        keywords: expect.arrayContaining(["tack", "coding-agents"]),
      });
    },
  );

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
