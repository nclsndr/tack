import { unmatchedProjectEntries } from "../../domain/choices/selection.ts";
import { profileApplicationFor } from "../../domain/profiles/profile-application.ts";
import {
  shadowedWarning,
  unmatchedProjectsWarning,
  type SetupWarning,
} from "../../domain/hints/setup-warnings.ts";
import type {
  Catalog,
  LinkableAddress,
  SelectableAddress,
} from "../../domain/sources/catalog-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { pickReferenceFor } from "../../domain/references/resource-reference.ts";
import { shadowedResources, type UserLink } from "./linked-for-user.ts";

/**
 * The setup warnings `sync` and `status` both report about what is selected: each user and project
 * resource of one name that reach one harness in the projects given, and, when it covers a project,
 * each resource whose `projects` metadata names no registered project. In a project with a fixed
 * profile application, which refuses picks, a shadow names the exclude for the user's side.
 *
 * @param projects - The projects the command reports, each with the linkable resources it selects.
 * @param userOnly - Whether the command is about the user alone, which reports no
 *   `projects-unmatched`: a project the user never registers is no fault of the user's.
 * @param sourceRegistrationId - The one source a sync names, whose resources alone it reports, as
 *   it reports only that source's partial causes; every source when absent.
 */
export const selectionWarnings = (
  state: State,
  catalog: Catalog,
  userLinks: ReadonlyArray<UserLink>,
  projects: ReadonlyArray<{
    readonly projectName: string;
    readonly selected: ReadonlyArray<LinkableAddress>;
  }>,
  userOnly: boolean,
  sourceRegistrationId?: string,
): ReadonlyArray<SetupWarning> => {
  const reference = (address: SelectableAddress) => pickReferenceFor(catalog, address);
  const concerns = (...addresses: ReadonlyArray<SelectableAddress>) =>
    sourceRegistrationId === undefined ||
    addresses.some((address) => address.sourceRegistrationId === sourceRegistrationId);
  return [
    ...shadowedResources(
      userLinks,
      projects.map((project) => ({
        ...project,
        fixed:
          profileApplicationFor(state, { _tag: "project", projectName: project.projectName }) !==
          undefined,
      })),
    ).flatMap((shadow) =>
      concerns(shadow.user, shadow.project) ? [shadowedWarning(shadow, reference)] : [],
    ),
    // A command about the user alone has no project to compare the names with.
    ...(userOnly
      ? []
      : unmatchedProjectEntries(catalog, new Set(state.data.projects.map(({ name }) => name)))
    ).flatMap(({ address, projects: names }) =>
      concerns(address) ? [unmatchedProjectsWarning(address, names, reference)] : [],
    ),
  ];
};
