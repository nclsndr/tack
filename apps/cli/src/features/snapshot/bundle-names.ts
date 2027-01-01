import { Effect } from "effect";
import { BundleError } from "../../domain/bundles/bundle-error.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { unusedBundleSources } from "../../domain/state/bundle-use.ts";
import {
  bundleNameFix,
  removableSourcesText,
  takenNameFact,
} from "../../domain/sources/catalog-schema.ts";
import { andList } from "../../domain/word-lists.ts";
import { nameClashes, withUnusedBundleSources } from "../sources/catalog.ts";
import {
  clashingSourceText,
  declaredLabelOf,
  labelSharers,
  withUnusedBundles,
} from "../sources/source.ts";
import type { CommandSnapshot } from "./command-snapshot.ts";

/**
 * Fails with a {@link BundleError} when a source the bundle provides, one of `incoming`, takes a
 * label or a skill or agent name that a source present holds, a built-in one included, or the
 * name of a skill Tack generates: each is unique across Tack's state, so the bundle registers
 * nothing. It names every such name with both sides, then the fix: remove each registered source
 * that holds a label, rename each registered skill or agent or remove its source, and apply again;
 * export the bundle again from a source that renames a name nothing can give up. `bundle export`
 * and `bundle check` run it among the built-in sources alone, so only the last fix is theirs. A
 * bundle applied again holds its own names under the same registrations, so they take none, and the
 * sources of another bundle, such as an earlier revision, hold none against it.
 */
export const refuseTakenBundleNames = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  incoming: ReadonlySet<string>,
) {
  const isIncoming = (id: string) => incoming.has(id);
  // Nothing uses the incoming sources before the command records what uses them, yet they take
  // their names as they then would; another bundle's sources, such as an earlier revision kept for
  // recovery, hold none of them.
  const inspections = withUnusedBundles(
    yield* snapshot.sourceInspections,
    ((yield* snapshot.catalog).unusedBundleSources ?? []).filter((id) => isIncoming(id) === false),
  );
  const catalog = withUnusedBundleSources(yield* snapshot.catalog, inspections);
  const labels = inspections.flatMap((inspection) => {
    if (inspection.status === "unhealthy" || isIncoming(inspection.registration.id) === false)
      return [];
    const holders = labelSharers(inspection, inspections).filter(
      ({ registration }) => isIncoming(registration.id) === false,
    );
    return holders.length === 0 ? [] : [{ label: declaredLabelOf(inspection), holders }];
  });
  const names = [
    ...nameClashes(catalog, isIncoming),
    ...(catalog.takenGeneratedNames ?? []).filter(({ resource }) =>
      isIncoming(resource.sourceRegistrationId),
    ),
  ];
  if (labels.length === 0 && names.length === 0) return;
  // No built-in source declares a bundle's label, so a label's holders are registered.
  const labelHolders = labels.flatMap(({ holders }) =>
    holders.map(({ registration }) => ({
      sourcePath: registration.canonicalPath,
      sourceRegistrationId: registration.id,
    })),
  );
  // The operator can change a registered source; a built-in resource or a generated skill stays.
  const changeable = names.flatMap(({ holder }) =>
    holder._tag === "resource" && holder.resource.origin === undefined ? [holder.resource] : [],
  );
  // Removing the holder of a label frees its skills and agents too.
  const renamable = changeable.filter((resource) =>
    labelHolders.every(
      ({ sourceRegistrationId }) => sourceRegistrationId !== resource.sourceRegistrationId,
    ),
  );
  yield* new BundleError({
    code: "profile-bundle-name-taken",
    message: [
      "The bundle's sources take names that sources present hold, and each label and each skill or agent name is unique across Tack's state.",
      ...labels.map(
        ({ label, holders: sharing }) =>
          `The label ${label} of a bundle source is declared by ${andList(sharing.map((inspection) => clashingSourceText({ inspection, registered: true })))}.`,
      ),
      ...names.map((taken) =>
        takenNameFact(
          taken,
          `${taken.resource.kind} ${taken.resource.name} of the bundle source ${taken.resource.source}`,
        ),
      ),
      ...(labelHolders.length === 0 ? [] : [`Remove ${removableSourcesText(labelHolders)}.`]),
      ...(renamable.length === 0 ? [] : [bundleNameFix(renamable)]),
      ...(labelHolders.length + changeable.length === 0 ? [] : ["Then run this command again."]),
      ...(changeable.length === names.length
        ? []
        : [
            "A name a built-in source or a skill Tack generates holds stays taken: export the bundle again from a source that renames it.",
          ]),
    ].join(" "),
  });
});

/**
 * Refuses, as `bundle apply` does, a change that puts a bundle revision back into use while another
 * source holds one of its names: `next` is the state the command would write from the snapshot's,
 * and `members` the resources it would select besides what `next` records, such as the members of
 * an enabled profile from other sources or the includes of a pick. A revision nothing in the
 * snapshot's state uses holds no name, so a source added meanwhile may have taken one; once `next`
 * or `members` use any of its sources, the whole revision would hold its names again. Nothing is
 * written before it passes.
 */
export const refuseRevisionsBackIntoUse = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  next: State,
  members: ReadonlyArray<{ readonly sourceRegistrationId: string }> = [],
) {
  const { sources } = snapshot.state.data;
  const unused = new Set(unusedBundleSources(snapshot.state));
  const stillUnused = new Set(unusedBundleSources(next));
  const named = new Set(members.map(({ sourceRegistrationId }) => sourceRegistrationId));
  const revisions = new Set(
    sources.flatMap((source) =>
      source.bundle !== undefined &&
      unused.has(source.id) &&
      (stillUnused.has(source.id) === false || named.has(source.id))
        ? [source.bundle.identity]
        : [],
    ),
  );
  if (revisions.size === 0) return;
  yield* refuseTakenBundleNames(
    snapshot,
    new Set(
      sources.flatMap((source) =>
        source.bundle !== undefined && revisions.has(source.bundle.identity) ? [source.id] : [],
      ),
    ),
  );
});
