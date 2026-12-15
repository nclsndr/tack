import { Effect, FileSystem, Path } from "effect";
import { BundleScanner } from "../../services/bundle-scanner.ts";
import { BundleError } from "../../domain/bundles/bundle-error.ts";
import { bundleSourceLabel } from "../../domain/bundles/bundle-registration.ts";
import type { BundleManifest } from "../../domain/bundles/bundle-schema.ts";
import type { ArchiveEntry } from "../../domain/bundles/tar.ts";
import type { SourceRegistration } from "../../domain/sources/source-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { unusedBundleSources } from "../../domain/state/bundle-use.ts";
import type { Choice } from "../../domain/choices/choice-schema.ts";
import {
  entryRootPath,
  takenNameFact,
  type ResolvedCatalog,
} from "../../domain/sources/catalog-schema.ts";
import { andList } from "../../domain/word-lists.ts";
import { nameClashes, withUnusedBundleSources } from "../sources/catalog.ts";
import {
  clashingSourceText,
  declaredLabelOf,
  labelSharers,
  withUnusedBundles,
} from "../sources/source.ts";
import { makeCommandSnapshot, type CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { readRegisteredProfile } from "./profile-reference.ts";
import { writeBundlePayload } from "./bundle-retention.ts";

/** Adds only validated artifact projections, preserving every unrelated source registration. */
export const withBundleSources = (
  state: State,
  registrations: ReadonlyArray<SourceRegistration>,
): State => ({
  ...state,
  data: {
    ...state.data,
    sources: [
      ...state.data.sources.filter((source) =>
        registrations.every((incoming) => incoming.id !== source.id),
      ),
      ...registrations,
    ],
  },
});

/**
 * Fails with a {@link BundleError} when a source the bundle provides, one of `incoming`, takes a
 * label or a skill or agent name that a source present holds, a built-in one included, or the
 * name of a skill Tack generates: each is unique across Tack's state, so the bundle registers
 * nothing. It names every such name with both sides, then the fix: remove each registered source
 * that holds one, named with its registration ID, and apply again; export the bundle again from a
 * source that renames a name nothing can give up. `bundle export` and `bundle check` run it among
 * the built-in sources alone, so only the second fix is theirs. A bundle applied again holds its
 * own names under the same registrations, so they take none, and the sources of another bundle,
 * such as an earlier revision, hold none against it.
 */
const refuseTakenBundleNames = Effect.fnUntraced(function* (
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
  // A source the operator registered can be removed; a built-in resource or a generated skill
  // stays. No built-in source declares a bundle's label, so a label's holders are registered.
  const removable = [
    ...new Map(
      [
        ...labels.flatMap(({ holders }) =>
          holders.map(({ registration }) => ({
            id: registration.id,
            path: registration.canonicalPath,
          })),
        ),
        ...names.flatMap(({ holder }) =>
          holder._tag === "resource" && holder.resource.origin === undefined
            ? [{ id: holder.resource.sourceRegistrationId, path: holder.resource.sourcePath }]
            : [],
        ),
      ].map((source) => [source.id, source]),
    ).values(),
  ];
  const stays = names.some(
    ({ holder }) => holder._tag === "generated" || holder.resource.origin !== undefined,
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
      ...(removable.length === 0
        ? []
        : [
            `Remove ${andList(removable.map(({ id, path }) => `the source at ${path} (registration ${id})`))} with \`tack source remove <registration ID>\`, then apply the bundle again.`,
          ]),
      ...(stays === false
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
 * an enabled profile from other sources. A revision nothing in the snapshot's state uses holds no
 * name, so a source added meanwhile may have taken one; once `next` or `members` use any of its
 * sources, the whole revision would hold its names again. Nothing is written before it passes.
 */
export const refuseRevivedBundleNames = Effect.fnUntraced(function* (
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

/**
 * Refuses, as `bundle apply` does, the includes among `choices` that put an earlier bundle revision
 * back into use while another source holds one of its names, before anything is written.
 */
export const refuseRevivingPicks = (snapshot: CommandSnapshot, choices: ReadonlyArray<Choice>) =>
  refuseRevivedBundleNames(
    snapshot,
    snapshot.state,
    choices.flatMap(({ address, decision }) => (decision === "include" ? [address] : [])),
  );

/** Checks projection semantics in private scratch space, then plans links against retained paths. */
export const inspectBundleProjection = Effect.fnUntraced(function* (
  state: State,
  registrations: ReadonlyArray<SourceRegistration>,
  manifest: BundleManifest,
  entries: ReadonlyArray<ArchiveEntry>,
) {
  const { inspectBundleSupport } = yield* Effect.promise(() => import("./bundle-support.ts"));
  const scanner = yield* BundleScanner;
  for (const source of manifest.sources) {
    const findings = inspectBundleSupport(
      scanner,
      entries.filter((entry) => entry.path.startsWith(`sources/${source.key}/`) === true),
      source.prerequisites,
    );
    const first = findings[0];
    if (first !== undefined)
      return yield* new BundleError({ code: "profile-bundle-incomplete", message: first.message });
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scratch = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "tack-bundle-check-" }),
  );
  const directory = path.join(scratch, "payload");
  yield* writeBundlePayload(directory, entries, manifest);
  const temporary = registrations.map((source) => ({
    ...source,
    canonicalPath: path.join(directory, "sources", source.bundle?.sourceKey ?? ""),
  }));
  const snapshot = yield* makeCommandSnapshot(withBundleSources(state, temporary));
  yield* refuseTakenBundleNames(snapshot, new Set(registrations.map(({ id }) => id)));
  const owner = registrations.find(
    (source) => source.bundle?.sourceKey === manifest.profile.sourceKey,
  );
  if (owner?.bundle === undefined)
    return yield* new BundleError({
      code: "profile-bundle-invalid",
      message: "Missing defining source mapping.",
    });
  const reference = `${bundleSourceLabel(owner.bundle)}:${manifest.profile.name}`;
  const loaded = yield* readRegisteredProfile(snapshot, reference);
  if (loaded.resolved === undefined || loaded.findings.length > 0)
    return yield* new BundleError({
      code: "profile-bundle-incomplete",
      message: `Projected profile is incomplete: ${loaded.findings.map((finding) => finding.message).join(" ")}`,
    });
  const observed = loaded.resolved;
  const catalog = yield* snapshot.catalog;
  const incomingIds = new Set(registrations.map((source) => source.id));
  if (catalog.quarantined.some((entry) => incomingIds.has(entry.sourceRegistrationId)))
    return yield* new BundleError({
      code: "profile-bundle-incomplete",
      message:
        "A projected source resource is quarantined. Repair its declaration/content before export.",
    });
  const published = new Set(
    manifest.sources.flatMap((source) =>
      source.resources.map((resource) => `${source.key}:${resource.kind}:${resource.name}`),
    ),
  );
  if (
    catalog.entries.some((entry) => {
      if (incomingIds.has(entry.sourceRegistrationId) === false) return false;
      const source = registrations.find(
        (registration) => registration.id === entry.sourceRegistrationId,
      );
      return (
        published.has(
          `${source?.bundle?.sourceKey}:${entry.address.kind}:${entry.address.name}`,
        ) === false
      );
    })
  )
    return yield* new BundleError({
      code: "profile-bundle-invalid",
      message:
        "A projection declares resources outside its exact inventory. Keep support files as support, with explicit declaration include patterns.",
    });
  const actual = [...observed.inventory.direct, ...observed.inventory.required];
  const expected = manifest.sources.flatMap((source) =>
    source.resources.map((resource) => ({ sourceKey: source.key, ...resource })),
  );
  if (
    actual.length !== expected.length ||
    expected.some((resource) => {
      const id = registrations.find(
        (source) => source.bundle?.sourceKey === resource.sourceKey,
      )?.id;
      const list = resource.direct ? observed.inventory.direct : observed.inventory.required;
      const entry = catalog.entries.find(
        (candidate) =>
          candidate.address.kind === resource.kind &&
          candidate.address.name === resource.name &&
          candidate.sourceRegistrationId === id,
      );
      const location =
        entry === undefined
          ? undefined
          : path.relative(entry.sourcePath, entryRootPath(entry)).split(path.sep).join("/");
      return (
        location !== resource.path ||
        list.every(
          (address) =>
            address.kind !== resource.kind ||
            address.name !== resource.name ||
            address.sourceRegistrationId !== id,
        )
      );
    })
  )
    return yield* new BundleError({
      code: "profile-bundle-invalid",
      message:
        "Readable direct/dependency inventory does not agree with the projected profile and resource bytes.",
    });
  const moved = (value: string) => {
    for (const temporarySource of temporary) {
      const destination = registrations.find(
        (source) => source.id === temporarySource.id,
      )?.canonicalPath;
      if (
        destination !== undefined &&
        (value === temporarySource.canonicalPath ||
          value.startsWith(temporarySource.canonicalPath + path.sep))
      )
        return destination + value.slice(temporarySource.canonicalPath.length);
    }
    return value;
  };
  const inspections = (yield* snapshot.sourceInspections).map((source) => ({
    ...source,
    registration:
      registrations.find((candidate) => candidate.id === source.registration.id) ??
      source.registration,
  }));
  const finalCatalog: ResolvedCatalog = {
    ...catalog,
    sources: catalog.sources.map((source) => ({
      ...source,
      registration:
        registrations.find((candidate) => candidate.id === source.registration.id) ??
        source.registration,
    })),
    entries: catalog.entries.map((entry) => ({
      ...entry,
      sourcePath: moved(entry.sourcePath),
      directoryPath: moved(entry.directoryPath),
      ...("filePath" in entry ? { filePath: moved(entry.filePath) } : {}),
      ...("skillFilePath" in entry ? { skillFilePath: moved(entry.skillFilePath) } : {}),
      ...("readerConfig" in entry
        ? { readerConfig: { ...entry.readerConfig, path: moved(entry.readerConfig.path) } }
        : {}),
    })),
  };
  const finalState = withBundleSources(state, registrations);
  const base = yield* makeCommandSnapshot(finalState);
  const finalSnapshot: CommandSnapshot = {
    ...base,
    sourceInspections: Effect.succeed(inspections),
    catalog: Effect.succeed(finalCatalog),
  };
  return {
    snapshot: finalSnapshot,
    verifiedProfile: {
      ...observed,
      owner: { ...observed.owner, registration: owner },
      file: moved(observed.file),
      catalog: finalCatalog,
    },
    reference,
  };
});
