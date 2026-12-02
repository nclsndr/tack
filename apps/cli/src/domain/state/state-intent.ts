import { type DocsProject, docsSettingsOf, type ExtensionId } from "@tackup/definitions";
import { resourceKinds } from "../resources/kinds.ts";
import { docsResourceIdentity } from "../docs/docs-schema.ts";
import type { Choice } from "../choices/choice-schema.ts";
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

/** One effective docs view for reading, writing-target lookup and mounting, including fixed inventory. */
export const docsSettingsFor = (state: State, projectName: string): DocsProject | undefined => {
  const project = state.data.projects.find((entry) => entry.name === projectName);
  return project === undefined
    ? undefined
    : docsSettingsOf(
        projectName,
        project.extensions?.docs,
        fixedResourcesOf(state, projectName, "docs"),
      );
};

/** Lists retained docs settings in project order for state inspection. */
export const allDocsSettings = (state: State): DocsProject[] =>
  state.data.projects.flatMap((project) => {
    const settings = docsSettingsFor(state, project.name);
    return settings === undefined ? [] : [settings];
  });

/** Updates one project's docs intent without a separate collection to retire later. */
export const withDocsSettings = (state: State, settings: DocsProject): State => ({
  ...state,
  data: {
    ...state.data,
    projects: state.data.projects.map((project) =>
      project.name === settings.projectName
        ? {
            ...project,
            extensions: {
              ...project.extensions,
              docs: {
                attachments: settings.attachments.map((resource) => ({
                  ...resource,
                  ...(settings.defaultWritingResource !== undefined &&
                  docsResourceIdentity(resource) ===
                    docsResourceIdentity(settings.defaultWritingResource)
                    ? { writingDefault: true as const }
                    : {}),
                })),
                ...(settings.destination === undefined
                  ? {}
                  : { destination: settings.destination }),
              },
            },
          }
        : project,
    ),
  },
});
