import { defineCommand, InvocationIssue, previewApply } from "@tackup/definitions";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import {
  ProjectInspectionsPayloadSchema,
  ProjectRegistrationPayloadSchema,
} from "../../features/projects/project.ts";
import {
  ProjectRefreshCommandPlanSchema,
  ProjectRefreshCommandResultSchema,
} from "../../features/refresh/project-refresh-schema.ts";
import {
  ProjectRemovalPlanSchema,
  ProjectRemovalResultSchema,
} from "../../features/removal/project-removal.ts";
import { booleanFlag, cleanupDetailsFlag, optionalStringFlag } from "./flag-utils.ts";
import { registeredListRow } from "./help-rows.ts";
import { removeRow } from "./sources.ts";
import { cwdFlag, projectFlag } from "./target-selector.ts";

/** Refuses a selector the refresh flags cannot form. */
const invalidSelector = (message: string) =>
  Effect.fail(new InvocationIssue({ code: "invalid-selector", message }));

/** `tack project`: every registered project, its roots and its health. */
export const projectList = defineCommand({
  tag: "project-list",
  owner: "core",
  grammar: {},
  writes: "nothing",
  payloads: { result: ProjectInspectionsPayloadSchema },
  help: {
    row: registeredListRow,
    description:
      "Register, refresh and remove Git projects; bare `project` inspects every registered project, its roots and its health",
    examples: [{ command: "tack project" }],
  },
});

/** `tack project add`: register the Git repository at the current directory. */
export const projectAdd = defineCommand({
  tag: "project-add",
  owner: "core",
  grammar: {
    name: Argument.String("name").pipe(
      Argument.withDescription("Project name used by --project selectors"),
    ),
    repositoryCwd: optionalStringFlag(
      "repository-cwd",
      "Register the repository at this directory instead of the current directory",
    ),
  },
  decode: ({ name, repositoryCwd }) =>
    Effect.succeed({ name, ...(repositoryCwd === undefined ? {} : { repositoryCwd }) }),
  writes: "intent",
  payloads: { applied: ProjectRegistrationPayloadSchema },
  help: {
    row: {
      group: "set-up",
      usage: "project add <name>",
      summary: "register the Git project in the current directory",
    },
    description:
      "Register the Git repository at the current directory, with its anchor and every non-bare worktree root",
    examples: [
      { command: "tack project add demo" },
      { command: "tack project add demo --repository-cwd /path/to/repository" },
    ],
  },
});

/** `tack project refresh`: preview worktree root and mount changes of the selected projects. */
export const projectRefresh = defineCommand({
  tag: "project-refresh",
  owner: "core",
  grammar: {
    ...previewApply,
    projectName: projectFlag,
    all: booleanFlag("all", "Select every registered project"),
    cwd: cwdFlag,
    details: cleanupDetailsFlag,
  },
  decode: ({ apply, projectName, all, cwd, details }) =>
    projectName !== undefined && all
      ? invalidSelector("--project and --all cannot be used together.")
      : cwd !== undefined && (projectName !== undefined || all)
        ? invalidSelector("--cwd can only be used with a bare selector.")
        : Effect.succeed({
            apply,
            details,
            ...(cwd === undefined ? {} : { cwd }),
            selector:
              projectName === undefined
                ? all
                  ? { _tag: "all" as const }
                  : { _tag: "bare" as const }
                : { _tag: "project" as const, projectName },
          }),
  writes: "files",
  payloads: { plan: ProjectRefreshCommandPlanSchema, applied: ProjectRefreshCommandResultSchema },
  help: {
    row: {
      group: "maintain",
      usage: "project refresh",
      summary: "update a project's worktree roots and their links",
    },
    description:
      "Preview worktree root and docs mount changes for the containing project; --all selects every project; --apply writes them",
    examples: [
      { command: "tack project refresh" },
      { command: "tack project refresh --project demo --apply" },
    ],
  },
});

/** `tack project remove`: preview removing a whole project and everything it was given. */
export const projectRemove = defineCommand({
  tag: "project-remove",
  owner: "core",
  grammar: {
    name: Argument.String("name").pipe(Argument.withDescription("Registered project name")),
    ...previewApply,
    details: cleanupDetailsFlag,
  },
  writes: "files",
  payloads: { plan: ProjectRemovalPlanSchema, applied: ProjectRemovalResultSchema },
  help: {
    row: removeRow,
    description:
      "Preview removing a whole project: every link and docs mount in its roots, its picks, docs settings and fixed profile application; --apply removes them, then the registration. The worktrees are never touched.",
    examples: [
      { command: "tack project remove demo" },
      { command: "tack project remove demo --apply" },
    ],
  },
});
