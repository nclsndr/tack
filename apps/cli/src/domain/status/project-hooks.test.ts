import { expect, it } from "vitest";
import { projectHooksText } from "./project-hooks.ts";

const on = (name: string) => ({ name, projectHookAdapters: ["codex"] as const });
const off = (name: string) => ({ name });

it.each([
  [
    "both settings, names in order",
    ["codex"],
    [on("web"), off("site"), on("app")],
    "codex on for app, web; off for site",
  ],
  ["every project on", ["claude", "codex"], [on("app")], "codex on for app"],
  ["every project off", ["codex"], [off("app")], "codex off for app"],
  [
    "an adapter that is not enabled, while a project has its hooks on",
    ["claude"],
    [on("app")],
    "codex (not enabled) on for app",
  ],
  [
    "nothing for an adapter that is not enabled and on nowhere",
    ["claude"],
    [off("app")],
    undefined,
  ],
  ["nothing without a project", ["codex"], [], undefined],
] as const)("says %s", (_case, enabledAdapters, projects, text) => {
  expect(projectHooksText({ enabledAdapters, projects })).toBe(text);
});
