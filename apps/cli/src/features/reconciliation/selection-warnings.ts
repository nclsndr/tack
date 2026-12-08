import { unmatchedProjectEntries } from "../../domain/choices/selection.ts";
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
import { pickReferenceFor } from "../sources/resource-reference.ts";
import { shadowedResources, type UserLink } from "./linked-for-user.ts";

/**
 * The setup warnings `sync` and `status` both report about what is selected: each user and project
 * resource of one name that reach one harness in the projects given, and each resource whose
 * `projects` metadata names no registered project.
 *
 * @param projects - The projects the command reports, each with the linkable resources it selects.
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
  sourceRegistrationId?: string,
): ReadonlyArray<SetupWarning> => {
  const reference = (address: SelectableAddress) => pickReferenceFor(catalog, address);
  const concerns = (...addresses: ReadonlyArray<SelectableAddress>) =>
    sourceRegistrationId === undefined ||
    addresses.some((address) => address.sourceRegistrationId === sourceRegistrationId);
  return [
    ...shadowedResources(userLinks, projects).flatMap((shadow) =>
      concerns(shadow.user, shadow.project) ? [shadowedWarning(shadow, reference)] : [],
    ),
    ...unmatchedProjectEntries(
      catalog,
      new Set(state.data.projects.map(({ name }) => name)),
    ).flatMap(({ address, projects: names }) =>
      concerns(address) ? [unmatchedProjectsWarning(address, names, reference)] : [],
    ),
  ];
};
