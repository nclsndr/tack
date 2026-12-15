import { expect, it } from "vitest";
import { sharedHookFilesOf, withSharedHookFiles } from "./state-intent.ts";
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

it("turns a shared hook file on for one project only, and leaves no key once none is on", () => {
  const app = { _tag: "project-root", projectName: "app" } as const;
  const site = { _tag: "project-root", projectName: "site" } as const;
  const shared = withSharedHookFiles(twoProjects, "app", ["codex", "codex"]);
  expect(sharedHookFilesOf(shared.data, app)).toEqual(["codex"]);
  expect(sharedHookFilesOf(shared.data, site)).toEqual([]);
  expect(sharedHookFilesOf(shared.data, { _tag: "user" })).toEqual([]);
  expect(withSharedHookFiles(shared, "app", [])).toEqual(twoProjects);
});
