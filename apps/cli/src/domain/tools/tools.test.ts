import { expect, it } from "vitest";
import {
  enabledToolsOf,
  switchedOffBuiltInSkills,
  switchOn,
  toolOfKind,
  withToolLines,
} from "./tools.ts";

it("reads the switched-on tools of a state, none when it records none", () => {
  expect(enabledToolsOf({})).toEqual([]);
  expect(enabledToolsOf({ enabledTools: ["docs"] })).toEqual(["docs"]);
});

it.each([
  ["docs", "docs"],
  ["script", "scripts"],
  ["skill", undefined],
  ["command", undefined],
  ["context", undefined],
] as const)("puts the %s kind in tool %s", (kind, tool) => {
  expect(toolOfKind(kind)).toBe(tool);
});

it("switches tools on beside the ones on, in canonical order, and never one off", () => {
  expect(switchOn([], ["scripts", "docs"])).toEqual(["docs", "scripts"]);
  expect(switchOn(["scripts"], [])).toEqual(["scripts"]);
});

it("leaves out the built-in skills of a switched-off tool only", () => {
  expect(switchedOffBuiltInSkills([])).toEqual(["write-reader-figures"]);
  expect(switchedOffBuiltInSkills(["docs"])).toEqual([]);
});

it("keeps a line marked for a tool only while that tool is on, without its marker", () => {
  const text = [
    "# Day two",
    "- Skill: sync.",
    "- Script: run it. <!-- tool: scripts -->",
    "- Docs: attach them. <!-- tool: docs -->",
    "",
  ].join("\n");

  expect(withToolLines(text, [])).toBe("# Day two\n- Skill: sync.\n");
  expect(withToolLines(text, ["docs", "scripts"])).toBe(
    "# Day two\n- Skill: sync.\n- Script: run it.\n- Docs: attach them.\n",
  );
});
