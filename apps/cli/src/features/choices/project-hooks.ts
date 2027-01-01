import { Effect, Schema } from "effect";
import {
  sharedHookFileIssue,
  sharedHookSettingsPath,
} from "../../domain/adapters/adapter-layout.ts";
import { adapterDescriptor, sharedHookAdapters } from "../../domain/adapters/adapter.ts";
import {
  AdapterIdSchema,
  type AdapterId,
  type AdapterDescriptor,
} from "../../domain/adapters/adapter-schema.ts";
import { CanonicalPathSchema } from "../../domain/identity/identity-schema.ts";
import { projectHookAdaptersOf, withProjectHookAdapters } from "../../domain/state/state-intent.ts";
import type { State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import { canonicalHome } from "../file-access.ts";
import { requireChoiceNamespace, requireRegisteredProject } from "./choice.ts";

/** Whether one project's hooks for one adapter go to its shared hook file, and that file per root. */
const ProjectHooksSettingSchema = Schema.Struct({
  projectName: Schema.String,
  adapter: AdapterIdSchema,
  enabled: Schema.Boolean,
  /** Whether the adapter is enabled: until it is, no sync writes the file. */
  adapterEnabled: Schema.Boolean,
  /** The shared hook file in each root of the project, except the user's own. */
  files: Schema.Array(CanonicalPathSchema),
});
type ProjectHooksSetting = typeof ProjectHooksSettingSchema.Type;

/** The `project hooks` payload: one setting per project and adapter with a shared hook file. */
export const ProjectHooksPayloadSchema = Schema.Struct({
  kind: Schema.Literal("project-hooks"),
  settings: Schema.Array(ProjectHooksSettingSchema),
});

/**
 * The `project hooks enable` and `project hooks disable` payload: the setting the command leaves,
 * and whether the command changed it.
 */
export const ProjectHooksChangeSchema = Schema.Struct({
  kind: Schema.Literal("project-hooks-change"),
  ...ProjectHooksSettingSchema.fields,
  changed: Schema.Boolean,
});

/** What turning a project's hooks for an adapter on or off changed. */
export type ProjectHooksChange = Omit<typeof ProjectHooksChangeSchema.Type, "kind">;

/**
 * Refuses an adapter that has no shared hook file, or a project root whose shared hook file is the
 * user's own, as for a project at the home folder, or one Tack cannot check because the home folder
 * is unknown: nothing was written.
 */
export class ProjectHooksError extends Schema.TaggedError<ProjectHooksError>()(
  "ProjectHooksError",
  {
    code: Schema.Literals([
      "project-hooks-unsupported",
      "project-hooks-user-file",
      "project-hooks-home-unknown",
    ]),
    message: Schema.String,
  },
) {}

/** A request to turn one project's hooks for one adapter on or off. */
export type ProjectHooksRequest = {
  readonly projectName: string;
  readonly adapter: AdapterId;
};

/**
 * Turning the hooks on or off, with the operator's home folder, whose hook file no project may take.
 * To turn them on, an unknown home is refused, never taken as no conflict.
 */
export type ProjectHooksSwitch = { readonly enabled: boolean; readonly home: string | undefined };

/** The project's own hook file for an adapter without a shared one, named in the refusal. */
const privateFileText = (descriptor: AdapterDescriptor) =>
  descriptor.projectHookSettings === undefined
    ? `Tack writes no hook for ${descriptor.id} in a project.`
    : `Its hooks for a project go to each root's ${descriptor.projectHookSettings.join("/")}, which stays out of commits.`;

/** The shared hook file in each root of a project, with why the project may not have hooks there. */
const sharedHookFilesOf = (
  state: State,
  { projectName, adapter }: ProjectHooksRequest,
  home: string | undefined,
) =>
  state.data.projects
    .filter(({ name }) => name === projectName)
    .flatMap(({ roots }) => roots)
    .map((canonicalPath) =>
      sharedHookSettingsPath(adapter, { _tag: "project-root", canonicalPath }),
    )
    .filter((file) => file !== undefined)
    .map((file) => ({ file, issue: sharedHookFileIssue(adapter, file, home) }));

/**
 * One project's setting for one adapter, read from a state. A root at the home folder has the user's
 * own hook file, which no sync writes or cleans for the project, so it is not listed.
 */
const settingOf = (
  state: State,
  { projectName, adapter }: ProjectHooksRequest,
  home: string | undefined,
): ProjectHooksSetting => ({
  projectName,
  adapter,
  enabled: projectHookAdaptersOf(state.data, { _tag: "project-root", projectName }).includes(
    adapter,
  ),
  adapterEnabled: state.data.enabledAdapters.includes(adapter),
  files: sharedHookFilesOf(state, { projectName, adapter }, home)
    .filter(({ issue }) => issue !== "user-file")
    .map(({ file }) => file),
});

/**
 * The project hooks setting of every registered project, or of one, for each adapter with a shared
 * hook file. Listing never mutates, so a project being removed is still listed.
 */
export const listProjectHooks = Effect.fn("choices.listProjectHooks")(function* (
  state: State,
  projectName: string | undefined,
  operatorHome: string | undefined,
) {
  const home = yield* canonicalHome(operatorHome);
  const names =
    projectName === undefined
      ? state.data.projects.map(({ name }) => name)
      : [(yield* requireRegisteredProject(state, projectName)).name];
  return names.flatMap((name) =>
    sharedHookAdapters.map((adapter) => settingOf(state, { projectName: name, adapter }, home)),
  );
});

/**
 * Refuses an adapter without a shared hook file, a project that cannot take the change, and, to
 * turn it on, a root whose shared hook file is the user's own or a home folder Tack does not know.
 */
const requireSharedHookFile = Effect.fnUntraced(function* (
  state: State,
  { projectName, adapter }: ProjectHooksRequest,
  change: ProjectHooksSwitch,
) {
  yield* requireChoiceNamespace(state, { _tag: "project", projectName });
  if (sharedHookAdapters.includes(adapter) === false)
    return yield* new ProjectHooksError({
      code: "project-hooks-unsupported",
      message: `${adapter} has no hook file a team commits that Tack writes. ${privateFileText(adapterDescriptor(adapter))}`,
    });
  if (change.enabled === false) return undefined;
  const refused = sharedHookFilesOf(state, { projectName, adapter }, change.home).find(
    ({ issue }) => issue !== undefined,
  );
  if (refused === undefined) return undefined;
  return yield* refused.issue === "home-unknown"
    ? new ProjectHooksError({
        code: "project-hooks-home-unknown",
        message: `Tack does not know your home folder, so it cannot tell whether project ${projectName} has a root there, whose ${adapter} hook file is your own. Set HOME to an absolute path, then try again.`,
      })
    : new ProjectHooksError({
        code: "project-hooks-user-file",
        message: `${refused.file} is your own ${adapter} hook file, not one a team commits: project ${projectName} has a root at your home folder, so Tack cannot write its hooks there.`,
      });
});

/**
 * Turns a project's hooks for an adapter on or off: while they are on, each sync writes them into
 * the file its team may commit, such as Codex's `.codex/hooks.json`; once they are off, the next
 * sync takes Tack's entries out of it. It writes only the project's intent, never a file.
 */
export const setProjectHooks = Effect.fn("choices.setProjectHooks")(function* (
  writer: StateCheckpointWriter,
  request: ProjectHooksRequest,
  change: ProjectHooksSwitch,
) {
  const { projectName, adapter } = request;
  const { enabled } = change;
  const home = yield* canonicalHome(change.home);
  return yield* writer.checkpoint((state) =>
    Effect.gen(function* () {
      yield* requireSharedHookFile(state, request, { enabled, home });
      const current = projectHookAdaptersOf(state.data, { _tag: "project-root", projectName });
      const changed = current.includes(adapter) !== enabled;
      const next = changed
        ? withProjectHookAdapters(
            state,
            projectName,
            enabled ? [...current, adapter] : current.filter((each) => each !== adapter),
          )
        : state;
      return { state: next, value: { ...settingOf(next, request, home), changed } };
    }),
  );
});
