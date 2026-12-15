import {
  defineCommand,
  InvocationIssue,
  previewApply,
  booleanFlag,
  optionalFlag,
  optionalStringFlag,
  ProjectNameSchema,
  type HelpRow,
} from "@tackup/definitions";
import { AdapterIdSchema, type AdapterId } from "../../domain/adapters/adapter-schema.ts";
import { sharedHookAdapters } from "../../domain/adapters/adapter.ts";
import {
  ProjectHooksChangeSchema,
  ProjectHooksPayloadSchema,
} from "../../features/choices/project-hooks.ts";
import { Effect } from "effect";
import { Argument, Flag } from "effect/cli";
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

/**
 * The `--project` flag of the `project hooks` commands. The flag other commands share says it can be
 * left out inside the project; here the project is never taken from the current directory.
 */
const namedProjectFlag = (description: string) =>
  optionalFlag(
    Flag.String("project").pipe(Flag.withSchema(ProjectNameSchema), Flag.withMetavar("name")),
    description,
  );

/** `tack project hooks`: whether each project's hooks go to its shared hook file. */
export const projectHooksList = defineCommand({
  tag: "project-hooks-list",
  owner: "core",
  grammar: { projectName: namedProjectFlag("List only this registered project, by name") },
  writes: "nothing",
  payloads: { result: ProjectHooksPayloadSchema },
  help: {
    row: {
      group: "inspect",
      usage: "project hooks",
      summary: "which projects write their hooks into the hook file their team may commit",
    },
    description:
      "Turn a project's hooks on or off for an adapter whose project hook file the team may commit; bare, list every project with the setting and the file",
    examples: [{ command: "tack project hooks" }, { command: "tack project hooks --project demo" }],
  },
});

/** The row `project hooks enable` and `project hooks disable` share. */
const projectHooksSwitchRow: HelpRow = {
  group: "select-and-deliver",
  usage: "project hooks enable|disable <adapter>",
  summary: "write a project's hooks into the hook file its team may commit, or stop",
};

/** The grammar of a command that turns one project's hooks for an adapter on or off. */
const projectHooksGrammar = {
  adapter: Argument.Literals("adapter", AdapterIdSchema.literals).pipe(
    Argument.withDescription(
      `The adapter whose project hook file the team may commit: ${sharedHookAdapters.join(", ")}`,
    ),
  ),
  projectName: namedProjectFlag("The registered project, by name; required"),
};

const projectHooksRequest = ({
  adapter,
  projectName,
}: {
  readonly adapter: AdapterId;
  readonly projectName: string | undefined;
}) =>
  projectName === undefined
    ? invalidSelector("Project hooks are turned on or off for one project: name it with --project.")
    : Effect.succeed({ adapter, projectName });

/** `tack project hooks enable`: let syncs write a project's hooks into its shared hook file. */
export const projectHooksEnable = defineCommand({
  tag: "project-hooks-enable",
  owner: "core",
  grammar: projectHooksGrammar,
  decode: projectHooksRequest,
  operands: { adapter: "free" },
  writes: "intent",
  // It refuses a root whose shared hook file is the user's own, so it reads the home folder.
  userTarget: "always",
  inverse: "project-hooks-disable",
  payloads: { applied: ProjectHooksChangeSchema },
  help: {
    row: projectHooksSwitchRow,
    description:
      "Let each sync write a project's hooks for an adapter into the project hook file its team may commit, such as Codex's .codex/hooks.json, which Tack otherwise never writes. Every teammate who commits the file runs the hooks; sync previews them first",
    examples: [{ command: "tack project hooks enable codex --project demo" }],
  },
});

/** `tack project hooks disable`: the next sync takes Tack's entries out of the shared hook file. */
export const projectHooksDisable = defineCommand({
  tag: "project-hooks-disable",
  owner: "core",
  grammar: projectHooksGrammar,
  decode: projectHooksRequest,
  operands: { adapter: "free" },
  writes: "intent",
  inverse: "project-hooks-enable",
  payloads: { applied: ProjectHooksChangeSchema },
  help: {
    row: projectHooksSwitchRow,
    description:
      "Stop writing a project's hooks into the hook file its team may commit: the next sync takes out the entries Tack wrote there and keeps everything else",
    examples: [{ command: "tack project hooks disable codex --project demo" }],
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
