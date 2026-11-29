import { describe, expect, it } from "vitest";
import { readerEngineRefusal, type ReaderEngine } from "./reader-engine.ts";

describe("readerEngineRefusal", () => {
  it.each<ReaderEngine>([{ _tag: "included" }, { _tag: "installed", version: "0.1.0" }])(
    "lets the reader start with an engine that is part of the run or at Tack's version: %o",
    (engine) => {
      expect(readerEngineRefusal(engine, "npm", "0.1.0")).toBeUndefined();
    },
  );

  it.each([
    ["npm", ["npm", "install", "--global", "@tackup/docs@0.1.0"]],
    ["bun", ["bun", "add", "--global", "@tackup/docs@0.1.0"]],
  ] as const)("names the %s command that installs a missing engine", (install, command) => {
    expect(readerEngineRefusal({ _tag: "missing" }, install, "0.1.0")).toEqual({
      kind: "not-installed",
      command,
      message: `tack docs serve needs the docs reader, which installs apart from Tack: run ${command.join(" ")}, then tack docs serve again.`,
    });
  });

  it("refuses an engine at another version than Tack's and names the command that aligns it", () => {
    expect(readerEngineRefusal({ _tag: "installed", version: "0.0.9" }, "npm", "0.1.0")).toEqual({
      kind: "version-mismatch",
      command: ["npm", "install", "--global", "@tackup/docs@0.1.0"],
      message:
        "The docs reader is @tackup/docs 0.0.9, but Tack is 0.1.0: run npm install --global @tackup/docs@0.1.0, then tack docs serve again.",
    });
  });

  it("sends a checkout back to its workspace install", () => {
    expect(readerEngineRefusal({ _tag: "missing" }, "source", "0.1.0")?.command).toEqual([
      "bun",
      "install",
    ]);
  });
});
