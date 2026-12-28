import { choiceIdentity, type Choice } from "../choices/choice-schema.ts";
import { allProfileLayers, profileLayersOf, withProfileLayers } from "./state-intent.ts";
import type { State, StateProject } from "./state-schema.ts";

const withoutSourceIntent = (
  project: StateProject,
  id: string,
  dropped: ReadonlySet<string>,
): StateProject => ({
  ...project,
  ...(project.choices === undefined
    ? {}
    : {
        choices: project.choices.filter(
          ({ address }) =>
            dropped.has(
              choiceIdentity({
                address,
                namespace: { _tag: "project", projectName: project.name },
              }),
            ) === false,
        ),
      }),
  ...(project.extensions?.docs === undefined
    ? {}
    : {
        extensions: {
          ...project.extensions,
          docs: {
            ...project.extensions.docs,
            attachments: project.extensions.docs.attachments.filter(
              (attachment) => attachment.sourceRegistrationId !== id,
            ),
          },
        },
      }),
});

/**
 * Forgets the source registration `id` and the intent that names it: the `picks` its removal drops
 * in every namespace, its docs attachments, and the layers and fixed applications of the profiles it
 * declares. Link evidence alone authorizes any cleanup still owed, so nothing waits for that
 * cleanup to settle.
 */
export const withoutSource = (
  current: State,
  { id, picks }: { readonly id: string; readonly picks: ReadonlyArray<Choice> },
): State => {
  const dropped = new Set(picks.map(choiceIdentity));
  const state = allProfileLayers(current)
    .filter((layer) => layer.sourceRegistrationId === id)
    .reduce(
      (kept, { namespace }) =>
        withProfileLayers(
          kept,
          namespace,
          profileLayersOf(kept, namespace).filter((layer) => layer.sourceRegistrationId !== id),
        ),
      current,
    );
  const { profileApplications: applications, guidanceOwners, ...data } = state.data;
  const owners = (guidanceOwners ?? []).filter((owner) => owner.sourceRegistrationId !== id);
  return {
    ...state,
    data: {
      ...data,
      ...(owners.length === 0 ? {} : { guidanceOwners: owners }),
      sources: state.data.sources.filter((source) => source.id !== id),
      userChoices: state.data.userChoices.filter(
        (choice) =>
          dropped.has(choiceIdentity({ ...choice, namespace: { _tag: "user" } })) === false,
      ),
      projects: state.data.projects.map((project) => withoutSourceIntent(project, id, dropped)),
      ...(applications === undefined
        ? {}
        : {
            profileApplications: applications.filter(
              (application) => application.sourceRegistrationId !== id,
            ),
          }),
    },
  };
};
