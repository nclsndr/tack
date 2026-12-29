import { Effect, FileSystem, Option, Path, type PlatformError } from "effect";
import { isReadonlyArrayNonEmpty } from "effect/Array";
import { StateStorageError } from "../../services/state-store.ts";
import { bundlesFolder } from "../../domain/bundles/bundle-registration.ts";
import type {
  BundleRevisionOutcome,
  BundleRevisionPlan,
} from "../../domain/state/bundle-revision-schema.ts";
import { bundleRevisionUses, withoutBundleRevisions } from "../../domain/state/bundle-use.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { removeEmptyFolders } from "../empty-folders.ts";
import { fileAccessFailure } from "../file-access.ts";

/**
 * Makes a folder and each folder below it writable, outermost first. `folder` is a real path, and a
 * folder reached through a link is left as it is.
 */
const unlockFolders = (
  folder: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.chmod(folder, 0o700);
    for (const name of yield* fileSystem.readDirectory(folder)) {
      const child = path.join(folder, name);
      const isOwn = (yield* fileSystem.realPath(child).pipe(Effect.option)).pipe(
        Option.contains(child),
      );
      if (isOwn && (yield* fileSystem.stat(child)).type === "Directory")
        yield* unlockFolders(child);
    }
  });

/**
 * Removes a folder of payloads, given by its real path, with everything in it. A payload keeps the
 * permissions its archive recorded, so when a read-only folder stops the removal, its folders are
 * made writable first.
 */
export const removePayloadFolder = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem
    .remove(folder, { recursive: true })
    .pipe(
      Effect.catch(() =>
        unlockFolders(folder).pipe(Effect.andThen(fileSystem.remove(folder, { recursive: true }))),
      ),
    );
});

/**
 * Removes the whole payloads folder of a state about to be deleted, with any payload no registration
 * names, such as one an interrupted `bundle apply` or a reset of an earlier release left. A link in
 * its place is removed alone.
 */
export const removeBundlesFolder = Effect.fnUntraced(function* (stateDirectory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(stateDirectory, bundlesFolder);
  yield* Effect.gen(function* () {
    if (Option.isSome(yield* fileSystem.readLink(folder).pipe(Effect.option)))
      yield* fileSystem.remove(folder);
    else if (yield* fileSystem.exists(folder))
      yield* removePayloadFolder(yield* fileSystem.realPath(folder));
  }).pipe(
    Effect.mapError((error) => {
      const failure = fileAccessFailure(error, folder);
      return new StateStorageError({
        message: `Tack could not remove its bundle payloads at ${failure.path}: ${failure.explanation}.`,
        operation: "delete bundle payloads",
        path: failure.path,
      });
    }),
  );
});

/**
 * Removes one payload folder, and says why when it stays. Only the folder Tack itself wrote goes:
 * one inside this state directory that no link leads to. A folder that is already gone is removed.
 */
const removePayload = Effect.fnUntraced(function* (
  stateDirectory: string,
  { identity, path: folder }: BundleRevisionPlan["removed"][number],
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.gen(function* () {
    if ((yield* fileSystem.exists(folder)) === false) return undefined;
    const own = path.join(yield* fileSystem.realPath(stateDirectory), bundlesFolder, identity);
    if (folder !== own || (yield* fileSystem.realPath(folder)) !== own)
      return "it is not the folder Tack wrote in this state directory; remove it by hand if nothing needs it";
    yield* removePayloadFolder(folder);
    return undefined;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.succeed(fileAccessFailure(error, folder).explanation),
    ),
  );
});

/**
 * Removes the bundle revisions a plan names: each payload folder, then, in the state it returns for
 * the caller to write, its registrations and the excludes that go with them. The files go before
 * their record, so a run that stops between the two leaves a registered revision that a later
 * command finds and removes again, never files that no record names. A revision that `state`, the
 * state after the rest of the command, still refers to is kept, as a link Tack could not change can
 * still point into it.
 */
export const removeBundleRevisions = Effect.fnUntraced(function* (
  stateDirectory: string,
  state: State,
  plan: BundleRevisionPlan | undefined,
) {
  if (plan === undefined || plan.removed.length === 0) return { outcomes: [], state };
  const outcomes = yield* Effect.forEach(plan.removed, (revision) =>
    Effect.gen(function* () {
      const { identity, path } = revision;
      const uses = bundleRevisionUses(state, identity);
      if (isReadonlyArrayNonEmpty(uses))
        return { _tag: "kept", identity, path, uses } satisfies BundleRevisionOutcome;
      const message = yield* removePayload(stateDirectory, revision);
      return message === undefined
        ? ({ _tag: "removed", identity, path } satisfies BundleRevisionOutcome)
        : ({ _tag: "failed", identity, path, message } satisfies BundleRevisionOutcome);
    }),
  );
  yield* removeEmptyFolders(stateDirectory, [bundlesFolder]);
  return {
    outcomes,
    state: withoutBundleRevisions(
      state,
      new Set(
        outcomes.flatMap((outcome) => (outcome._tag === "removed" ? [outcome.identity] : [])),
      ),
    ),
  };
});
