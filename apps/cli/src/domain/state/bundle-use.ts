import { allChoices, allProfileLayers } from "./state-intent.ts";
import type { State } from "./state-schema.ts";

/**
 * The registration ID of each source something in `state` uses: a fixed application of one of its
 * profiles or with one of its resources in its inventory, an include of one of its resources, an
 * enabled profile layer of one of its profiles, a docs attachment of one of its folders, a link
 * record of one of its resources (a link Tack made or a removal it owes), a journal entry, or the
 * settings entry record of one of its hooks for the user or for a registered project. A record of a
 * project that is no longer registered uses nothing: no sync plans that project again.
 */
const usedSources = (state: State): ReadonlySet<string> => {
  const { data } = state;
  const projects = new Set(data.projects.map((project) => project.name));
  return new Set([
    ...(data.profileApplications ?? []).flatMap((application) => [
      application.sourceRegistrationId,
      ...application.inventory.map((address) => address.sourceRegistrationId),
    ]),
    ...allChoices(state).flatMap(({ address, decision }) =>
      decision === "include" ? [address.sourceRegistrationId] : [],
    ),
    ...allProfileLayers(state).map((layer) => layer.sourceRegistrationId),
    ...data.projects.flatMap((project) =>
      (project.extensions?.docs?.attachments ?? []).map(
        (attachment) => attachment.sourceRegistrationId,
      ),
    ),
    ...data.links.map((record) => record.resource.sourceRegistrationId),
    ...(data.journal ?? []).flatMap((entry) => [
      entry.link.resource.sourceRegistrationId,
      ...(entry._tag === "replace" ? [entry.previous.resource.sourceRegistrationId] : []),
    ]),
    ...(data.settingsEntries ?? []).flatMap((record) =>
      record.target._tag === "user" || projects.has(record.target.projectName)
        ? [record.resource.sourceRegistrationId]
        : [],
    ),
  ]);
};

/**
 * The registration IDs of the sources of each bundle revision that nothing in `state` uses, in
 * state order. A revision is used as a whole: when anything uses one of its sources, all of them
 * are. An unused revision stays retained for recovery, and its skills and agents hold no name.
 */
export const unusedBundleSources = (state: State): ReadonlyArray<string> => {
  const used = usedSources(state);
  const usedRevisions = new Set(
    state.data.sources.flatMap((source) =>
      source.bundle !== undefined && used.has(source.id) ? [source.bundle.identity] : [],
    ),
  );
  return state.data.sources.flatMap((source) =>
    source.bundle === undefined || usedRevisions.has(source.bundle.identity) ? [] : [source.id],
  );
};
