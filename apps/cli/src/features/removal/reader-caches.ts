import {
  compareCodeUnits,
  isReaderCache,
  isReaderCacheOf,
  readerCacheDropped,
  readerCacheFolders,
  readerCacheLock,
  readerCachesDirectory,
} from "@tackup/definitions";
import { Effect, FileSystem, Option, Path, type PlatformError } from "effect";
import type { ReaderCacheOutcome } from "../../domain/reconciliation/removal-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { acquireExclusiveLock, processLockProtocol } from "../../services/exclusive-lock.ts";
import { StateStorageError } from "../../services/state-store.ts";
import { removeEmptyFolders } from "../empty-folders.ts";
import { fileAccessFailure } from "../file-access.ts";
import { projectAllRoots } from "../projects/project.ts";

/** The operation a {@link StateStorageError} names when a reader cache cannot be removed. */
export const readerCacheRemoval = "remove a reader cache";

/** Whether a path is a folder itself, not a link to one: a reader writes its cache in no other. */
const isRealFolder = Effect.fnUntraced(function* (path: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  if (Option.isSome(yield* fileSystem.readLink(path).pipe(Effect.option))) return false;
  return (yield* fileSystem.stat(path)).type === "Directory";
}, Effect.option);

/**
 * The reader caches that go when a command turns the state `before` into `after`: those of the
 * projects it forgets, or every one when `after` is `undefined`, as a reset leaves no project. With
 * the first go any that an earlier command dropped and a killed reader left, unless a project that
 * stays owns it again. A file or a link named like a cache is not one, and stays.
 */
export const freedReaderCaches = Effect.fnUntraced(function* (
  stateDirectory: string,
  before: State,
  after: State | undefined,
) {
  const kept = after?.data.projects ?? [];
  const keptNames = new Set(kept.map(({ name }) => name));
  const forgotten = before.data.projects.filter(({ name }) => keptNames.has(name) === false);
  if (after !== undefined && forgotten.length === 0) return [];
  const isOfOne = (projects: State["data"]["projects"], folder: string) =>
    projects.some((project) =>
      isReaderCacheOf(folder, { name: project.name, roots: projectAllRoots(project) }),
    );
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = readerCachesDirectory(stateDirectory);
  const folders = yield* fileSystem
    .readDirectory(directory)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  return yield* Effect.filter(
    folders
      .filter(isReaderCache)
      .toSorted(compareCodeUnits)
      .map((folder) => path.join(directory, folder)),
    Effect.fnUntraced(function* (cache) {
      if (Option.contains(yield* isRealFolder(cache), true) === false) return false;
      const folder = path.basename(cache);
      if (after === undefined || isOfOne(forgotten, folder)) return true;
      if (isOfOne(kept, folder)) return false;
      const dropped = yield* fileSystem.exists(readerCacheDropped(cache)).pipe(Effect.option);
      return Option.contains(dropped, true);
    }),
  );
});

/** Fails on the first folder in `folder`, itself included, that Tack cannot read and write. */
const checkFolders = (
  folder: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.access(folder, { readable: true, writable: true });
    for (const name of yield* fileSystem.readDirectory(folder)) {
      const child = path.join(folder, name);
      if (Option.contains(yield* isRealFolder(child), true)) yield* checkFolders(child);
    }
  });

/**
 * Removes a reader cache Tack holds the lock of. When a folder inside denies access, the system
 * says only that the cache is not empty, so the failure is that folder's own.
 */
const removeCacheFolder = Effect.fnUntraced(function* (cache: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.remove(cache, { recursive: true, force: true }).pipe(
    Effect.catch((error) =>
      Effect.gen(function* () {
        const denied = Option.filter(
          yield* Effect.flip(checkFolders(cache)).pipe(Effect.option),
          ({ reason }) => reason._tag === "PermissionDenied",
        );
        return yield* Effect.fail(Option.isSome(denied) ? denied.value : error);
      }),
    ),
  );
});

/**
 * Removes the reader caches in `directories`, whether the docs extension is on or off. A cache a
 * running reader holds stays, since its next build would fail without it: it is marked as dropped
 * first, so its session removes it when it stops. One that a session removed meanwhile is removed.
 */
export const removeReaderCaches = Effect.fnUntraced(function* (
  stateDirectory: string,
  directories: ReadonlyArray<string>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const storageError = (path: string, explanation: string) =>
    new StateStorageError({
      message: `Tack could not remove the reader cache at ${path}: ${explanation}. Fix that, then run the same command again.`,
      operation: readerCacheRemoval,
      path,
    });
  const outcomes = yield* Effect.forEach(directories, (path) =>
    Effect.gen(function* () {
      yield* fileSystem.writeFileString(readerCacheDropped(path), "");
      const lock = yield* acquireExclusiveLock(readerCacheLock(path), processLockProtocol);
      // A cache that stays keeps no lock, so a retry in this process does not find it in use.
      yield* removeCacheFolder(path).pipe(Effect.onError(() => lock.release.pipe(Effect.ignore)));
      return { _tag: "removed", path } satisfies ReaderCacheOutcome;
    }).pipe(
      Effect.catchTags({
        LockBusyError: () => Effect.succeed({ _tag: "in-use", path } satisfies ReaderCacheOutcome),
        LockStorageError: (error) => Effect.fail(storageError(path, error.message)),
        PlatformError: (error) => {
          if (error.reason._tag === "NotFound")
            return Effect.succeed({ _tag: "removed", path } satisfies ReaderCacheOutcome);
          const failure = fileAccessFailure(error, path);
          return Effect.fail(
            storageError(
              path,
              failure.path === path
                ? failure.explanation
                : `${failure.explanation} at ${failure.path}`,
            ),
          );
        },
      }),
    ),
  );
  if (directories.length > 0) yield* removeEmptyFolders(stateDirectory, readerCacheFolders);
  return outcomes;
});
