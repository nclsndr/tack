import { bundleFactsDigest } from "../../domain/bundles/bundle-codec.ts";
import { Effect, FileSystem, Path } from "effect";
import { SecureRandom } from "effect/crypto";
import type { BundleManifest } from "../../domain/bundles/bundle-schema.ts";
import type { ArchiveEntry } from "../../domain/bundles/tar.ts";
import {
  bundlesFolder,
  bundleSourceLabel,
  bundleRegistrations,
} from "../../domain/bundles/bundle-registration.ts";
import { BundleError } from "../../domain/bundles/bundle-error.ts";
import { bundleRevisionUses } from "../../domain/state/bundle-use.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { bundleIntegrityIssue } from "../sources/bundle-integrity.ts";
import { resolveStateDirectory, type StateOptions } from "../../services/state-store.ts";

/** Why the payload at `directory` is not the one its registrations recorded, if it is not. */
const payloadIssue = Effect.fnUntraced(function* (
  directory: string,
  manifest: BundleManifest,
  registrations: State["data"]["sources"],
  state: State,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const rootEntries = (yield* fs.readDirectory(directory)).sort();
  const keys = (yield* fs.readDirectory(path.join(directory, "sources"))).sort();
  if (
    JSON.stringify(rootEntries) !== JSON.stringify(["manifest.json", "sources"]) ||
    JSON.stringify(keys) !== JSON.stringify(manifest.sources.map((source) => source.key).sort())
  )
    return `Foreign/changed retained payload inventory at ${directory}. Repair it before reuse.`;
  for (const registration of registrations) {
    const issue = yield* bundleIntegrityIssue(registration, state.data.sources);
    if (issue !== undefined) return issue;
  }
  return undefined;
});

/** Validates recipient identity and path occupancy without retaining or registering incoming bytes. */
export const planBundleRetention = Effect.fnUntraced(function* (
  state: State,
  options: StateOptions,
  manifest: BundleManifest,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const stateRoot = yield* fs.realPath(yield* resolveStateDirectory(options));
  const directory = path.join(stateRoot, bundlesFolder, manifest.identity);
  const prior = state.data.sources.filter(
    (source) => source.bundle?.identity === manifest.identity,
  );
  const occupied = yield* fs.exists(directory);
  const fail = (message: string) =>
    Effect.fail(new BundleError({ code: "profile-bundle-identity", message }));
  let ancestor = directory;
  while ((yield* fs.exists(ancestor)) === false) ancestor = path.dirname(ancestor);
  if ((yield* fs.realPath(ancestor)) !== ancestor)
    return yield* fail(
      `Unsafe retained payload parent ${ancestor}. Repair it or choose a different dedicated context; force cannot bypass identity checks.`,
    );
  if (occupied === true && prior.length === 0)
    return yield* fail(
      `Foreign occupied payload destination ${directory}: Tack has no record of it, and matching bytes do not authorize takeover. Delete that folder, or run \`tack state reset --apply\`, which removes it with all of Tack's state, then apply the bundle again.`,
    );
  if (
    prior.length > 0 &&
    (prior.length !== manifest.sources.length ||
      new Set(prior.map((source) => source.bundle?.sourceKey)).size !== prior.length)
  )
    return yield* fail(
      `Bundle ${manifest.identity} has duplicate/missing source mappings. Repair its retained registrations.`,
    );
  const ids = new Map<string, string>();
  for (const source of manifest.sources) {
    const existing = prior.find((candidate) => candidate.bundle?.sourceKey === source.key);
    ids.set(source.key, existing?.id ?? (yield* random.uuidV4()));
  }
  const registrations = yield* Effect.fromResult(
    bundleRegistrations(manifest, ids, (key) => path.join(directory, "sources", key)),
  );
  for (const registration of registrations) {
    const previous = prior.find((candidate) => candidate.id === registration.id);
    if (previous !== undefined && bundleFactsDigest(previous) !== bundleFactsDigest(registration))
      return yield* fail(
        `Changed retained mapping for ${registration.bundle?.sourceKey} at ${previous.canonicalPath}; force cannot rebind it.`,
      );
    const conflicting = state.data.sources.find(
      (candidate) =>
        candidate.id !== registration.id && candidate.canonicalPath === registration.canonicalPath,
    );
    if (conflicting !== undefined)
      return yield* fail(
        `Payload source ${registration.bundle?.sourceKey} is occupied by unrelated registration ${conflicting.id}.`,
      );
  }
  // An apply that stopped while it wrote the payload, or a removal that failed or stopped part-way,
  // leaves registrations that nothing refers to, with some or none of their files. The bundle is
  // written again under them; a payload something refers to is never replaced.
  const isUnused = bundleRevisionUses(state, manifest.identity).length === 0;
  const issue =
    prior.length === 0
      ? undefined
      : yield* payloadIssue(directory, manifest, prior, state).pipe(
          Effect.catch((error) =>
            isUnused === true ? Effect.succeed("its files cannot be read") : Effect.fail(error),
          ),
        );
  if (issue !== undefined && isUnused === false) return yield* fail(issue);
  const owner = registrations.find(
    (source) => source.bundle?.sourceKey === manifest.profile.sourceKey,
  );
  if (owner?.bundle === undefined)
    return yield* fail("The defining source projection has no local mapping.");
  return {
    directory,
    registrations,
    /** Whether the payload on disk is kept, written, or removed first as a damaged one. */
    payload:
      prior.length > 0 && issue === undefined
        ? ("reuse" as const)
        : occupied === true
          ? ("rewrite" as const)
          : ("write" as const),
    reference: `${bundleSourceLabel(owner.bundle)}:${manifest.profile.name}`,
  };
});

/**
 * Writes validated regular payloads into an empty directory the caller made; never runs an
 * archive-supplied helper.
 */
export const writeBundlePayload = Effect.fnUntraced(function* (
  directory: string,
  entries: ReadonlyArray<ArchiveEntry>,
  manifest?: BundleManifest,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const entry of entries) {
    const absolute = path.join(directory, entry.path);
    yield* fs.makeDirectory(path.dirname(absolute), { recursive: true });
    if (entry.kind === "directory") yield* fs.makeDirectory(absolute, { recursive: true });
    else {
      yield* fs.writeFile(absolute, entry.bytes, { flag: "wx", mode: entry.mode });
      yield* fs.chmod(absolute, entry.mode);
    }
  }
  if (manifest !== undefined)
    yield* fs.writeFileString(
      path.join(directory, "manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
      { flag: "wx", mode: 0o644 },
    );
  for (const entry of [...entries].reverse())
    if (entry.kind === "directory") yield* fs.chmod(path.join(directory, entry.path), entry.mode);
});
