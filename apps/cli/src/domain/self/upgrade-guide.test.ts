import { describe, expect, it } from "vitest";
import { upgradeGuide } from "./upgrade-guide.ts";

describe("upgradeGuide", () => {
  it.each([
    ["npm", { _tag: "missing" }, ["npm", "install", "--global", "@tackup/cli@latest"]],
    ["bun", { _tag: "missing" }, ["bun", "add", "--global", "@tackup/cli@latest"]],
    [
      "npm",
      { _tag: "installed", version: "0.1.0" },
      ["npm", "install", "--global", "@tackup/cli@latest", "@tackup/docs@latest"],
    ],
    [
      "bun",
      { _tag: "installed", version: "0.0.9" },
      ["bun", "add", "--global", "@tackup/cli@latest", "@tackup/docs@latest"],
    ],
  ] as const)(
    "names the %s command, with the docs reader when it is installed: %o",
    (install, engine, command) => {
      const guide = upgradeGuide(install, "0.1.0", "0.1.0+gabc1234", engine);

      expect(guide.command).toEqual(command);
      expect(guide.message).toContain(`Run ${command.join(" ")}, then tack init`);
    },
  );

  it("sends a checkout to Git, whatever its reader", () => {
    const guide = upgradeGuide("source", "0.1.0", "0.1.0+gabc1234", { _tag: "included" });

    expect(guide.command).toBeNull();
    expect(guide.message).toContain("pull it and run bun install");
  });
});
