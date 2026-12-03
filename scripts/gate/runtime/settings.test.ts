import { describe, expect, it } from "vitest";
import { readSettings } from "./settings.ts";

describe("readSettings", () => {
  it("reads the command, and leaves the checks of a package and the reader to their own settings", () => {
    expect(readSettings(["node", "--", "/bin/tack", "--x"], { PATH: "/usr/bin" })).toEqual({
      label: "node",
      command: ["/bin/tack", "--x"],
      path: "/usr/bin",
      root: undefined,
      runtime: undefined,
      packageRun: false,
      readerAbsent: false,
      stamp: undefined,
      tsc: undefined,
    });
  });

  it("reads each setting a package lane gives, GATE_PATH before PATH", () => {
    expect(
      readSettings(["package", "--", "/bin/tack"], {
        PATH: "/usr/bin",
        GATE_PATH: "/tools",
        GATE_ROOT: "/scratch",
        GATE_RUNTIME: "bun",
        GATE_PACKAGE: "1",
        GATE_READER: "absent",
        GATE_STAMP: "0.1.0+gabc",
        GATE_TSC: "/tsc",
      }),
    ).toMatchObject({
      path: "/tools",
      root: "/scratch",
      runtime: "bun",
      packageRun: true,
      readerAbsent: true,
      stamp: "0.1.0+gabc",
      tsc: "/tsc",
    });
  });

  it("checks no package for any other GATE_PACKAGE, and refuses a run without a command", () => {
    expect(readSettings(["x", "--", "y"], { GATE_PACKAGE: "true" }).packageRun).toBe(false);
    for (const args of [[], ["node", "/bin/tack"], ["node", "--"]])
      expect(() => readSettings(args, {}), args.join()).toThrow("Usage:");
  });
});
