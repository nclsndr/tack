import { describe, expect, it } from "vitest";
import { upgradeGuide } from "./upgrade-guide.ts";

describe("upgradeGuide", () => {
  it("upgrades a package install and each enabled payload in one command", () => {
    expect(upgradeGuide("npm", "0.4.0", "0.4.0+gabc", ["@tackup/docs"])).toEqual({
      kind: "upgrade-guide",
      version: "0.4.0",
      stamp: "0.4.0+gabc",
      install: "npm",
      command: ["npm", "install", "--global", "@tackup/cli@latest", "@tackup/docs@latest"],
      message:
        "Tack 0.4.0+gabc was installed with npm, which owns its upgrades. Run npm install --global @tackup/cli@latest @tackup/docs@latest, then tack init to point the built-in skills at the new version.",
    });
    expect(upgradeGuide("bun", "0.4.0", "0.4.0+gabc").command).toEqual([
      "bun",
      "add",
      "--global",
      "@tackup/cli@latest",
    ]);
  });

  it("names no command for a checkout, which upgrades by pulling", () => {
    expect(upgradeGuide("source", "0.4.0", "0.4.0+gabc", ["@tackup/docs"])).toMatchObject({
      command: null,
      message: expect.stringContaining("pull it and run bun install"),
    });
  });
});
