import { compareCodeUnits, type ExtensionId, type SourceResource } from "@tackup/definitions";
import type { AdapterId } from "../adapters/adapter-schema.ts";
import { layersIn, type ResolvedProfileLayer } from "../choices/profile-layer.ts";
import { resourceKinds } from "../resources/kinds.ts";
import type { Choice, Namespace } from "../choices/choice-schema.ts";
import { profileLayerIdentity, type ProfileLayer } from "../choices/profile-layer-schema.ts";
import { sortAndDedupeBy } from "../identity/ordering.ts";
import type { ProjectRecord } from "../projects/project-schema.ts";
import type { UnsyncedHookEntries } from "../settings-entries/plan-schema.ts";
import type { SettingsEntryRecord } from "../settings-entries/record-schema.ts";
import type { State, StateProject } from "./state-schema.ts";

/**
 * Replaces one registered project with what `update` returns, or forgets it for `undefined`. An
 * unregistered project, or an update that returns the same record, leaves the state as it was.
 */
export const updateProject = (
  state: State,
  projectName: string,
  update: (project: StateProject) => StateProject | undefined,
): State => {
  const project = state.data.projects.find((candidate) => candidate.name === projectName);
  if (project === undefined) return state;
  const next = update(project);
  if (next === project) return state;
  const projects =
    next === undefined
      ? state.data.projects.filter((candidate) => candidate !== project)
      : state.data.projects.map((candidate) => (candidate === project ? next : candidate));
  return { ...state, data: { ...state.data, projects } };
};

/** Projects own their decisions; this view supplies namespaces to selection and reports. */
export const allChoices = (state: State): Choice[] => [
  ...state.data.userChoices.map((choice) => ({
    ...choice,
    namespace: { _tag: "user" as const },
  })),
  ...state.data.projects.flatMap((project) =>
    (project.choices ?? []).map((choice) => ({
      ...choice,
      namespace: { _tag: "project" as const, projectName: project.name },
    })),
  ),
];

/**
 * Why no sync plans a settings entry record, or undefined when one does. A project the operator
 * asked to remove counts as gone: its plan said which entries stay, so Tack owes none of them.
 */
export const unsyncedReasonOf = (
  data: {
    readonly enabledAdapters: ReadonlyArray<AdapterId>;
    readonly projects: ReadonlyArray<ProjectRecord>;
  },
  { adapter, target }: Pick<SettingsEntryRecord, "adapter" | "target">,
): UnsyncedHookEntries["reason"] | undefined => {
  if (target._tag === "project-root") {
    const project = data.projects.find(({ name }) => name === target.projectName);
    if (
      project?.removalIntent !== "project" &&
      project?.removingRoots?.includes(target.canonicalPath) === true
    )
      return "root-handed-off";
    if (project?.roots.includes(target.canonicalPath) !== true) return "root-unregistered";
  }
  return data.enabledAdapters.includes(adapter) ? undefined : "adapter-disabled";
};

/** The profile layers the operator enabled in one namespace, in canonical order. */
export const profileLayersOf = (state: State, namespace: Namespace): ReadonlyArray<ProfileLayer> =>
  (namespace._tag === "user"
    ? state.data.userProfileLayers
    : state.data.projects.find((project) => project.name === namespace.projectName)
        ?.profileLayers) ?? [];

/** Every enabled profile layer with the namespace that holds it, the user's first. */
export const allProfileLayers = (
  state: State,
): ReadonlyArray<ProfileLayer & { readonly namespace: Namespace }> =>
  [
    { _tag: "user" as const },
    ...state.data.projects.map(({ name }) => ({ _tag: "project" as const, projectName: name })),
  ].flatMap((namespace) =>
    profileLayersOf(state, namespace).map((layer) => ({ ...layer, namespace })),
  );

/** Replaces one namespace's profile layers; an empty list leaves no key in the document. */
export const withProfileLayers = (
  state: State,
  namespace: Namespace,
  layers: ReadonlyArray<ProfileLayer>,
): State => {
  const stored = sortAndDedupeBy(layers, profileLayerIdentity);
  if (namespace._tag === "user") {
    const { userProfileLayers: _replaced, ...data } = state.data;
    return {
      ...state,
      data: { ...data, ...(stored.length === 0 ? {} : { userProfileLayers: stored }) },
    };
  }
  return updateProject(state, namespace.projectName, ({ profileLayers: _replaced, ...rest }) => ({
    ...rest,
    ...(stored.length === 0 ? {} : { profileLayers: stored }),
  }));
};

/**
 * The adapters whose project hooks a target's project turned on, so its hooks go to the shared hook
 * file; none for the user target or a project that turned none on.
 */
export const projectHookAdaptersOf = (
  state: { readonly projects: ReadonlyArray<ProjectHooksIntent> },
  target:
    | { readonly _tag: "project-root"; readonly projectName: string }
    | { readonly _tag: "user" },
): ReadonlyArray<AdapterId> =>
  target._tag === "user"
    ? []
    : (state.projects.find((project) => project.name === target.projectName)?.projectHookAdapters ??
      []);

/** The part of a registered project that says for which adapters its project hooks are on. */
export type ProjectHooksIntent = {
  readonly name: string;
  readonly projectHookAdapters?: ReadonlyArray<AdapterId>;
};

/** Replaces the adapters of one project's hooks; an empty list leaves no key in the document. */
export const withProjectHookAdapters = (
  state: State,
  projectName: string,
  adapters: ReadonlyArray<AdapterId>,
): State =>
  updateProject(state, projectName, ({ projectHookAdapters: _replaced, ...rest }) => {
    const stored = [...new Set(adapters)].sort(compareCodeUnits);
    return { ...rest, ...(stored.length === 0 ? {} : { projectHookAdapters: stored }) };
  });

/** The resources of one owner's kinds a fixed profile application gives a project, if one does. */
export const fixedResourcesOf = (state: State, projectName: string, owner: ExtensionId) =>
  state.data.profileApplications
    ?.find(
      (application) =>
        application.namespace["_tag"] === "project" &&
        application.namespace.projectName === projectName,
    )
    ?.inventory.filter((address) => resourceKinds[address.kind].owner === owner)
    .map((address) => ({ name: address.name, sourceRegistrationId: address.sourceRegistrationId }));

/** The resources of one owner's kinds that a project's enabled profile layers bring. */
export const layeredResourcesOf = (
  layers: ReadonlyArray<ResolvedProfileLayer>,
  projectName: string,
  owner: ExtensionId,
): ReadonlyArray<SourceResource> =>
  layersIn(layers, { _tag: "project", projectName }).flatMap(({ members }) =>
    members
      .filter((address) => resourceKinds[address.kind].owner === owner)
      .map(({ name, sourceRegistrationId }) => ({ name, sourceRegistrationId })),
  );

/** Stores one extension's slice on one project record. */
export const withProjectSlice = <Id extends ExtensionId>(
  state: State,
  projectName: string,
  id: Id,
  slice: NonNullable<NonNullable<State["data"]["projects"][number]["extensions"]>[Id]>,
): State =>
  updateProject(state, projectName, (project) => ({
    ...project,
    extensions: { ...project.extensions, [id]: slice },
  }));
