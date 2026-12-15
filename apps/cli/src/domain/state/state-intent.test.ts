import { expect, it } from "vitest";
import { projectHookAdaptersOf, withProjectHookAdapters } from "./state-intent.ts";
import { emptyState, type State } from "./state-schema.ts";

const project = (name: string) => ({
  name,
  gitCommonDirectory: `/work/${name}/.git`,
  roots: [`/work/${name}`],
  removingRoots: [],
});

const twoProjects: State = {
  ...emptyState(),
  data: { ...emptyState().data, projects: [project("app"), project("site")] },
};

it("turns project hooks on for one project only, and leaves no key once none is on", () => {
  const app = { _tag: "project-root", projectName: "app" } as const;
  const site = { _tag: "project-root", projectName: "site" } as const;
  const turnedOn = withProjectHookAdapters(twoProjects, "app", ["codex", "codex"]);
  expect(projectHookAdaptersOf(turnedOn.data, app)).toEqual(["codex"]);
  expect(projectHookAdaptersOf(turnedOn.data, site)).toEqual([]);
  expect(projectHookAdaptersOf(turnedOn.data, { _tag: "user" })).toEqual([]);
  expect(withProjectHookAdapters(turnedOn, "app", [])).toEqual(twoProjects);
});
