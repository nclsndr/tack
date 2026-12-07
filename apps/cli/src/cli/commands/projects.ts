import {
  defineCommand,
  InvocationIssue,
  previewApply,
  booleanFlag,
  optionalStringFlag,
} from "@tackup/definitions";
import { Effect } from "effect";
import { Argument } from "effect/cli";
import {
  ProjectInspectionsPayloadSchema,
  ProjectRegistrationPayloadSchema,
  ProjectRegistrationPlanSchema,
} from "../../features/projects/project.ts";
import {
  ProjectRenamePayloadSchema,
  ProjectRenamePlanSchema,
} from "../../features/registration/project-rename.ts";
import {
  ProjectRefreshCommandPlanSchema,
  ProjectRefreshCommandResultSchema,
} from "../../features/refresh/project-refresh-schema.ts";
import {
  ProjectRemovalPlanSchema,
  ProjectRemovalResultSchema,
} from "../../features/removal/project-removal.ts";
import { cleanupDetailsFlag } from "./flag-utils.ts";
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
      "Register, rename, refresh and remove Git projects; bare, list every registered project with its roots and health",
    examples: [{ command: "tack project" }],
  },
});

/** `tack project add`: preview registering the Git repository at the current directory and syncing it. */
export const projectAdd = defineCommand({
  tag: "project-add",
  owner: "core",
  grammar: {
    name: Argument.String("name").pipe(
      Argument.withDescription("Project name used by --project selectors"),
    ),
    repositoryCwd: optionalStringFlag(
      "repository-cwd",
      "Register the repository at this directory, not the current one",
    ),
    ...previewApply,
  },
  decode: ({ name, repositoryCwd, apply }) =>
    Effect.succeed({ name, ...(repositoryCwd === undefined ? {} : { repositoryCwd }), apply }),
  operands: { name: "free" },
  writes: "files",
  inverse: "project-remove",
  payloads: { plan: ProjectRegistrationPlanSchema, applied: ProjectRegistrationPayloadSchema },
  help: {
    row: {
      group: "set-up",
      usage: "project add <name>",
      summary: "register the Git project in the current directory, and link it",
    },
    description:
      "Preview registering the Git repository at the current directory, with every non-bare worktree root, and the links its sync makes; --apply registers it, then syncs it",
    examples: [
      { command: "tack project add demo" },
      { command: "tack project add demo --repository-cwd ~/code/app --apply" },
    ],
  },
});

/** `tack project refresh`: preview worktree root and link changes of the selected projects. */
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
      "Preview a project's worktree root changes and the links they change; --apply writes them. Bare selects the containing project; --all selects every project",
    examples: [
      { command: "tack project refresh" },
      { command: "tack project refresh --project demo --apply" },
    ],
  },
});

/** `tack project rename`: preview giving a registered project another name, keeping all it was given. */
export const projectRename = defineCommand({
  tag: "project-rename",
  owner: "core",
  grammar: {
    name: Argument.String("name").pipe(Argument.withDescription("Registered project name")),
    newName: Argument.String("new-name").pipe(
      Argument.withDescription("Project name used by --project selectors from now on"),
    ),
    ...previewApply,
  },
  operands: { name: "projects", "new-name": "free" },
  writes: "files",
  payloads: { plan: ProjectRenamePlanSchema, applied: ProjectRenamePayloadSchema },
  help: {
    row: {
      group: "maintain",
      usage: "project rename <name> <new-name>",
      summary: "give a project another name, keeping its picks and links",
    },
    description:
      "Preview renaming a registered project, keeping its roots, picks, profiles, extension settings and links; --apply renames it, then syncs it under the new name. Its worktrees are never touched",
    examples: [
      { command: "tack project rename demo app" },
      { command: "tack project rename demo app --apply" },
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
  operands: { name: "projects" },
  writes: "files",
  inverse: "project-add",
  payloads: { plan: ProjectRemovalPlanSchema, applied: ProjectRemovalResultSchema },
  help: {
    row: removeRow,
    description:
      "Preview removing a project's links, picks, extension settings and fixed profile application; --apply removes them, then the registration. Its worktrees are never touched",
    examples: [
      { command: "tack project remove demo" },
      { command: "tack project remove demo --apply" },
    ],
  },
});
