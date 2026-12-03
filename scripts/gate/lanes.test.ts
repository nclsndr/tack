import { describe, expect, it } from "vitest";
import {
  broughtDependencies,
  laneIds,
  readRequest,
  registrySpecs,
  runtimeGateEnvironment,
} from "./lanes.ts";

describe("readRequest", () => {
  it("builds this checkout in the docs lane unless told otherwise", () => {
    expect(readRequest(["node", "/bin/node"], {})).toEqual({
      runtime: "node",
      binary: "/bin/node",
      lane: "docs",
      registryVersion: undefined,
    });
  });

  it("reads the core lane and the version to install from npm", () => {
    expect(readRequest(["bun", "/bin/bun", "core"], { GATE_REGISTRY: "0.1.0" })).toMatchObject({
      runtime: "bun",
      lane: "core",
      registryVersion: "0.1.0",
    });
  });

  it.each([
    { args: [] },
    { args: ["deno", "/bin/deno"] },
    { args: ["node"] },
    { args: ["node", "/bin/node", "reader"] },
    { args: ["node", "/bin/node", "core", "extra"] },
  ])("refuses $args", ({ args }) => {
    expect(() => readRequest(args, {})).toThrow("Usage:");
  });

  it("refuses an empty version rather than build the checkout", () => {
    expect(() => readRequest(["node", "/bin/node"], { GATE_REGISTRY: "" })).toThrow(
      "GATE_REGISTRY",
    );
  });
});

describe("lanes", () => {
  it("installs both packages with docs and the CLI alone without", () => {
    expect(laneIds("docs")).toEqual(["cli", "docs"]);
    expect(laneIds("core")).toEqual(["cli"]);
    expect(registrySpecs("docs", "0.1.0")).toEqual(["@tackup/cli@0.1.0", "@tackup/docs@0.1.0"]);
    expect(registrySpecs("core", "0.1.0")).toEqual(["@tackup/cli@0.1.0"]);
  });

  it("tells the runtime gate that core has no reader, and to check an installed package", () => {
    const environment = (lane: "docs" | "core") =>
      runtimeGateEnvironment({ runtime: "node", lane }, "/root", "/tools", "/tsc");
    expect(environment("core")).toMatchObject({ GATE_READER: "absent", GATE_PACKAGE: "1" });
    expect(environment("docs")).toMatchObject({
      GATE_READER: "installed",
      GATE_RUNTIME: "node",
      GATE_PATH: "/tools:/usr/bin:/bin",
    });
  });
});

describe("broughtDependencies", () => {
  const alone = { manifest: {}, files: ["dist", "package.json"], siblings: ["@tackup"] };

  it("accepts a CLI that installs alone", () => {
    expect(broughtDependencies("core", alone)).toEqual([]);
    expect(broughtDependencies("docs", { ...alone, siblings: ["@tackup", "react"] })).toEqual([]);
  });

  it("names a listed dependency, a nested install and, without docs, any other package", () => {
    expect(
      broughtDependencies("core", {
        manifest: { dependencies: { effect: "4.1.5" } },
        files: ["dist", "node_modules"],
        siblings: [".package-lock.json", "@tackup", "react"],
      }),
    ).toEqual(["effect", "react", "node_modules"]);
  });
});
