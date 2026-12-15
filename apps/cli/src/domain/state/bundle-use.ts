import type { State } from "./state-schema.ts";

/**
 * The registration ID of each source something in `state` uses: a fixed application of one of its
 * profiles or with one of its resources in its inventory, an include of one of its resources, an
 * enabled profile layer of one of its profiles, a link record of one of its resources (a link Tack
 * made or a removal it owes), a journal entry, or a settings entry record of one of its hooks.
 */
const usedSources = (state: State): ReadonlySet<string> => {
  const { data } = state;
  const layers = [
    ...(data.userProfileLayers ?? []),
    ...data.projects.flatMap((project) => project.profileLayers ?? []),
  ];
  const includes = [
    ...data.userChoices,
    ...data.projects.flatMap((project) => project.choices ?? []),
  ].filter(({ decision }) => decision === "include");
  return new Set([
    ...(data.profileApplications ?? []).flatMap((application) => [
      application.sourceRegistrationId,
      ...application.inventory.map((address) => address.sourceRegistrationId),
    ]),
    ...includes.map(({ address }) => address.sourceRegistrationId),
    ...layers.map((layer) => layer.sourceRegistrationId),
    ...data.links.map((record) => record.resource.sourceRegistrationId),
    ...(data.journal ?? []).flatMap((entry) => [
      entry.link.resource.sourceRegistrationId,
      ...(entry._tag === "replace" ? [entry.previous.resource.sourceRegistrationId] : []),
    ]),
    ...(data.settingsEntries ?? []).map((record) => record.resource.sourceRegistrationId),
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
