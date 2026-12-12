import { compareCodeUnits, type ExtensionId, type SourceResource } from "@tackup/definitions";
import type { AdapterId } from "../adapters/adapter-schema.ts";
import { layersIn, type ResolvedProfileLayer } from "../choices/profile-layer.ts";
import { resourceKinds } from "../resources/kinds.ts";
import type { Choice, Namespace } from "../choices/choice-schema.ts";
import { profileLayerIdentity, type ProfileLayer } from "../choices/profile-layer-schema.ts";
import { sortAndDedupeBy } from "../identity/ordering.ts";
import type { State } from "./state-schema.ts";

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
  return {
    ...state,
    data: {
      ...state.data,
      projects: state.data.projects.map((project) => {
        if (project.name !== namespace.projectName) return project;
        const { profileLayers: _replaced, ...rest } = project;
        return { ...rest, ...(stored.length === 0 ? {} : { profileLayers: stored }) };
      }),
    },
  };
};

/**
 * The adapters whose shared hook file a target's project turned on, so the project's hooks go to
 * that file; none for the user target or a project that turned none on.
 */
export const sharedHookFilesOf = (
  state: State,
  target:
    | { readonly _tag: "project-root"; readonly projectName: string }
    | { readonly _tag: "user" },
): ReadonlyArray<AdapterId> =>
  target._tag === "user"
    ? []
    : (state.data.projects.find((project) => project.name === target.projectName)
        ?.sharedHookFiles ?? []);

/** The adapters whose shared hook file one project turned on. */
export type SharedHookFiles = {
  readonly projectName: string;
  readonly adapters: ReadonlyArray<AdapterId>;
};

/** Every project that turned a shared hook file on, with the adapters it turned on. */
export const allSharedHookFiles = (state: State): ReadonlyArray<SharedHookFiles> =>
  state.data.projects.flatMap((project) =>
    project.sharedHookFiles === undefined
      ? []
      : [{ projectName: project.name, adapters: project.sharedHookFiles }],
  );

/** Replaces one project's shared hook files; an empty list leaves no key in the document. */
export const withSharedHookFiles = (
  state: State,
  projectName: string,
  adapters: ReadonlyArray<AdapterId>,
): State => ({
  ...state,
  data: {
    ...state.data,
    projects: state.data.projects.map((project) => {
      if (project.name !== projectName) return project;
      const { sharedHookFiles: _replaced, ...rest } = project;
      const stored = [...new Set(adapters)].sort(compareCodeUnits);
      return { ...rest, ...(stored.length === 0 ? {} : { sharedHookFiles: stored }) };
    }),
  },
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
): State => ({
  ...state,
  data: {
    ...state.data,
    projects: state.data.projects.map((project) =>
      project.name === projectName
        ? { ...project, extensions: { ...project.extensions, [id]: slice } }
        : project,
    ),
  },
});
