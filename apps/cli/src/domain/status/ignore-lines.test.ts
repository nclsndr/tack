import { expect, it } from "@effect/vitest";
import { projectIgnoreLines } from "./ignore-lines.ts";

const app = { _tag: "project-root", canonicalPath: "/code/app", projectName: "app" } as const;
const worktree = { ...app, canonicalPath: "/code/app-feature" } as const;

it("lists the line of each kept link, the docs folder in each root and each kept mount, with what Git is asked", () => {
  expect(
    projectIgnoreLines({
      destinations: [
        { _tag: "matching", destinationPath: "/code/app/.claude/skills/review", target: app },
        {
          _tag: "expected-absent",
          destinationPath: "/code/app-feature/.claude/skills/review",
          target: worktree,
        },
        // Not a link Tack keeps there, nor one inside its root, nor a project's.
        {
          _tag: "foreign-destination",
          destinationPath: "/code/app/.claude/skills/mine",
          target: app,
        },
        { _tag: "matching", destinationPath: "/elsewhere/.claude/skills/review", target: app },
        {
          _tag: "matching",
          destinationPath: "/home/ada/.claude/skills/review",
          target: { _tag: "user", canonicalPath: "/home/ada" },
        },
      ],
      projects: [
        {
          name: "app",
          docsDestination: ".tack/docs",
          roots: [{ path: "/code/app" }, { path: "/code/app-feature" }],
        },
        { name: "api", docsDestination: "handbook", roots: [{ path: "/code/api" }] },
      ],
      keptMounts: [
        { projectName: "api", destinationPath: "/code/api/.tack/scripts/build" },
        { projectName: "api", destinationPath: "/code/api/tools/run" },
        // A mount outside every root of its project, or of a project no longer reported.
        { projectName: "api", destinationPath: "/tmp/run" },
        { projectName: "gone", destinationPath: "/code/gone/.tack/run" },
      ],
    }),
  ).toEqual([
    { projectName: "app", root: "/code/app", line: "/.tack/", path: ".tack/docs/", docs: true },
    {
      projectName: "app",
      root: "/code/app-feature",
      line: "/.tack/",
      path: ".tack/docs/",
      docs: true,
    },
    { projectName: "api", root: "/code/api", line: "/handbook/", path: "handbook/", docs: true },
    {
      projectName: "app",
      root: "/code/app",
      line: "/.claude/skills/review",
      path: ".claude/skills/review",
      docs: false,
    },
    {
      projectName: "app",
      root: "/code/app-feature",
      line: "/.claude/skills/review",
      path: ".claude/skills/review",
      docs: false,
    },
    {
      projectName: "api",
      root: "/code/api",
      line: "/.tack/",
      path: ".tack/scripts/build",
      docs: false,
    },
    { projectName: "api", root: "/code/api", line: "/tools/run", path: "tools/run", docs: false },
  ]);
});
