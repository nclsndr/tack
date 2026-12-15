import { expect, it } from "vitest";
import { projectHooksOf, withProjectHooks } from "./state-intent.ts";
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
  const turnedOn = withProjectHooks(twoProjects, "app", ["codex", "codex"]);
  expect(projectHooksOf(turnedOn.data, app)).toEqual(["codex"]);
  expect(projectHooksOf(turnedOn.data, site)).toEqual([]);
  expect(projectHooksOf(turnedOn.data, { _tag: "user" })).toEqual([]);
  expect(withProjectHooks(turnedOn, "app", [])).toEqual(twoProjects);
});
