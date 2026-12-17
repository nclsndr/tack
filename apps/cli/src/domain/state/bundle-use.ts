import { isReadonlyArrayNonEmpty } from "effect/Array";
import { bundleSourceLabel } from "../bundles/bundle-registration.ts";
import { posixPath } from "../identity/portable.ts";
import type { SettingsEntryRecord } from "../settings-entries/record-schema.ts";
import type { BundleRevisionPlan, BundleUse } from "./bundle-revision-schema.ts";
import { withoutSource } from "./source-lifecycle.ts";
import { allChoices, allProfileLayers } from "./state-intent.ts";
import type { State } from "./state-schema.ts";

/**
 * Everything in `state` that uses a source, with the registration ID of that source: a fixed
 * application of one of its profiles or with one of its resources in its inventory, an include of
 * one of its resources, an enabled profile layer of one of its profiles, a docs attachment of one of
 * its folders, a link record of one of its resources (a link Tack made or a removal it owes), a
 * journal entry, or the settings entry record of one of its hooks, when `counts` holds for it.
 */
const sourceUses = (
  state: State,
  counts: (record: SettingsEntryRecord) => boolean,
): ReadonlyArray<{ readonly id: string; readonly use: BundleUse }> => {
  const { data } = state;
  return [
    ...(data.profileApplications ?? []).flatMap((application) => {
      const { namespace, profileName } = application;
      const ids = [
        application.sourceRegistrationId,
        ...application.inventory.map((address) => address.sourceRegistrationId),
      ];
      return [...new Set(ids)].map((id) => ({
        id,
        use: { _tag: "fixed-application" as const, namespace, profileName },
      }));
    }),
    ...allChoices(state).flatMap(({ address, decision, namespace }) =>
      decision === "include"
        ? [
            {
              id: address.sourceRegistrationId,
              use: { _tag: "include" as const, namespace, kind: address.kind, name: address.name },
            },
          ]
        : [],
    ),
    ...allProfileLayers(state).map(({ sourceRegistrationId, namespace, profileName }) => ({
      id: sourceRegistrationId,
      use: { _tag: "profile-layer" as const, namespace, profileName },
    })),
    ...data.projects.flatMap((project) =>
      (project.extensions?.docs?.attachments ?? []).map(({ sourceRegistrationId, name }) => ({
        id: sourceRegistrationId,
        use: { _tag: "docs-attachment" as const, projectName: project.name, name },
      })),
    ),
    ...data.links.map(({ resource, destinationPath, removal }) => ({
      id: resource.sourceRegistrationId,
      use: {
        _tag: removal === undefined ? ("link" as const) : ("pending-removal" as const),
        destinationPath,
      },
    })),
    ...(data.journal ?? []).flatMap((entry) =>
      [entry.link, ...(entry._tag === "replace" ? [entry.previous] : [])].map(
        ({ resource, destinationPath }) => ({
          id: resource.sourceRegistrationId,
          use: { _tag: "interrupted-change" as const, destinationPath },
        }),
      ),
    ),
    ...(data.settingsEntries ?? []).filter(counts).map(({ resource, settingsPath }) => ({
      id: resource.sourceRegistrationId,
      use: { _tag: "hook-entry" as const, settingsPath, hook: resource.name },
    })),
  ];
};

/**
 * One bundle revision of a state: its sources in state order and everything that uses one, where two
 * uses of two of its sources can read alike.
 */
type BundleRevision = {
  readonly identity: string;
  readonly sources: State["data"]["sources"];
  readonly uses: ReadonlyArray<BundleUse>;
};

/**
 * The bundle revisions of `state`, in state order. A revision is used as a whole: a use of one of
 * its sources is a use of the revision.
 */
const bundleRevisions = (
  state: State,
  counts: (record: SettingsEntryRecord) => boolean = () => true,
): ReadonlyArray<BundleRevision> => {
  const uses = sourceUses(state, counts);
  const identities = new Set(
    state.data.sources.flatMap(({ bundle }) => (bundle === undefined ? [] : [bundle.identity])),
  );
  return [...identities].map((identity) => {
    const sources = state.data.sources.filter(({ bundle }) => bundle?.identity === identity);
    const ids = new Set(sources.map(({ id }) => id));
    return {
      identity,
      sources,
      uses: uses.flatMap(({ id, use }) => (ids.has(id) ? [use] : [])),
    };
  });
};

/** The distinct uses of a list by their text, in order; every use is built with its keys in one order. */
const usesByText = (uses: ReadonlyArray<BundleUse>): ReadonlyMap<string, BundleUse> =>
  new Map(uses.map((use) => [JSON.stringify(use), use]));

/**
 * The registration IDs of the sources of each bundle revision that nothing in `state` uses, in
 * state order: its skills and agents hold no name. The settings entry record of a project that is no
 * longer registered is no use here, as no sync plans that project again. It still refers to the
 * revision, whose files its hook runs, so {@link planBundleRevisions} does not remove it.
 */
export const unusedBundleSources = (state: State): ReadonlyArray<string> => {
  const projects = new Set(state.data.projects.map((project) => project.name));
  const unused = new Set(
    bundleRevisions(
      state,
      ({ target }) => target._tag === "user" || projects.has(target.projectName),
    ).flatMap(({ uses, sources }) => (uses.length === 0 ? sources.map(({ id }) => id) : [])),
  );
  return state.data.sources.flatMap(({ id }) => (unused.has(id) ? [id] : []));
};

/** Whether a use is the operator's intent, not what an earlier delivery left. */
const isIntent = ({ _tag }: BundleUse) =>
  _tag === "fixed-application" ||
  _tag === "include" ||
  _tag === "profile-layer" ||
  _tag === "docs-attachment";

/** The folder that holds a revision's payload: each source is at `sources/<key>` below it. */
const payloadPath = ({ sources }: BundleRevision) =>
  posixPath.dirname(posixPath.dirname(sources[0]?.canonicalPath ?? ""));

/**
 * What a command that turns the state `before` into `after` does with the bundle revisions, or
 * undefined when it has nothing to say: it removes every one nothing in `after` refers to, whether
 * this command or an earlier one superseded it. One that something still refers to stays, and is
 * named when the command ends a use of it or when only an earlier delivery refers to it.
 *
 * @param applied - The digest of the revision the command applies, which it never reports.
 */
export const planBundleRevisions = (
  before: State,
  after: State,
  applied?: string,
): BundleRevisionPlan | undefined => {
  const revisions = bundleRevisions(after).filter(({ identity }) => identity !== applied);
  const usesBefore = new Map(bundleRevisions(before).map(({ identity, uses }) => [identity, uses]));
  const removed = revisions.flatMap((revision) => {
    const ids = new Set(revision.sources.map(({ id }) => id));
    return revision.uses.length > 0
      ? []
      : [
          {
            identity: revision.identity,
            path: payloadPath(revision),
            sources: revision.sources.flatMap(({ id, bundle }) =>
              bundle === undefined
                ? []
                : [{ registrationId: id, label: bundleSourceLabel(bundle) }],
            ),
            excludes: allChoices(after).filter(({ address }) =>
              ids.has(address.sourceRegistrationId),
            ),
          },
        ];
  });
  const kept = revisions.flatMap((revision) => {
    const { identity } = revision;
    const left = usesByText(revision.uses);
    const uses = [...left.values()];
    const endsOne = [...usesByText(usesBefore.get(identity) ?? []).keys()].some(
      (use) => left.has(use) === false,
    );
    return isReadonlyArrayNonEmpty(uses) && (endsOne || uses.some(isIntent) === false)
      ? [{ identity, path: payloadPath(revision), uses }]
      : [];
  });
  return removed.length === 0 && kept.length === 0 ? undefined : { removed, kept };
};

/** What still refers to the revision `identity` in `state`, as {@link planBundleRevisions} reads it. */
export const bundleRevisionUses = (state: State, identity: string): ReadonlyArray<BundleUse> => [
  ...usesByText(
    bundleRevisions(state).find((revision) => revision.identity === identity)?.uses ?? [],
  ).values(),
];

/** Forgets the sources of the revisions `identities` and the excludes that name their resources. */
export const withoutBundleRevisions = (state: State, identities: ReadonlySet<string>): State =>
  state.data.sources
    .filter(({ bundle }) => bundle !== undefined && identities.has(bundle.identity))
    .reduce(
      (kept, { id }) =>
        withoutSource(kept, {
          id,
          picks: allChoices(kept).filter(({ address }) => address.sourceRegistrationId === id),
        }),
      state,
    );
