import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { emptyState } from "../../domain/state/state-schema.ts";
import { bundleRegistrations } from "../../domain/bundles/bundle-registration.ts";
import { inspectBundleProjection } from "./bundle-snapshot.ts";
import type { BundleManifest } from "../../domain/bundles/bundle-schema.ts";
import type { ArchiveEntry } from "../../domain/bundles/tar.ts";
import { readBundleArchive } from "./bundle-read.ts";

/** Verifies the projected manifest's actual meaning in scratch space, with no recipient authority. */
export const checkBundleProjection = Effect.fnUntraced(function* (archive: {
  readonly manifest: BundleManifest;
  readonly entries: ReadonlyArray<ArchiveEntry>;
}) {
  const random = yield* SecureRandom.SecureRandom;
  const ids = new Map<string, string>();
  for (const source of archive.manifest.sources) ids.set(source.key, yield* random.uuidV4());
  const registrations = yield* Effect.fromResult(
    bundleRegistrations(archive.manifest, ids, (key) => `/bundle-inspection/${key}`),
  );
  yield* inspectBundleProjection(emptyState(), registrations, archive.manifest, archive.entries);
});

/** Checks bytes and complete resource/profile linkage offline without original sources or state. */
export const inspectBundle = (file: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const archive = yield* readBundleArchive(file);
      yield* checkBundleProjection(archive);
      return archive;
    }),
  );
