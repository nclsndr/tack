import { Effect, FileSystem, Option } from "effect";
import {
  DocsHost,
  readerCacheDirectory,
  readerCacheDropped,
  readerCacheLock,
  type ReaderCacheProject,
  type StateHandle,
} from "@tackup/definitions";
import type { ReaderProjectInput } from "@tackup/docs/search-core";
import { ReaderCorpus } from "../services/reader-corpus.ts";

/**
 * Loads a project's saved docs from the facts its reader cache keeps, without holding the cache:
 * only a reader session writes there, and a load never does. A project never served loads in full.
 */
export const loadCachedProject = Effect.fnUntraced(function* (
  state: StateHandle,
  input: ReaderProjectInput,
) {
  const cacheDirectory = readerCacheDirectory(
    yield* (yield* DocsHost).stateDirectory(state),
    input.project,
  );
  return yield* (yield* ReaderCorpus).loadProject(input, cacheDirectory);
});

/**
 * Removes the cache in `directory` when a command dropped it while a session held it, as `project
 * remove` and `state reset` do. A session that took the lock since removes it when it ends.
 */
const removeDroppedCache = Effect.fnUntraced(function* (directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  if ((yield* fileSystem.exists(readerCacheDropped(directory))) === false) return;
  yield* (yield* DocsHost).lock(readerCacheLock(directory));
  yield* fileSystem.remove(directory, { recursive: true });
});

/**
 * Holds the project's reader cache for the rest of the scope, returning its directory. It returns
 * `undefined` when another session holds it or the state cannot hold it: the reader then builds
 * from a private temporary cache, as a cold start, and the session still starts. A cache dropped
 * while the scope held it goes when the scope ends.
 */
export const holdReaderCache = Effect.fnUntraced(function* (
  stateDirectory: string,
  project: ReaderCacheProject,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const host = yield* DocsHost;
  const directory = readerCacheDirectory(stateDirectory, project);
  const held = yield* Effect.acquireRelease(
    fileSystem
      .makeDirectory(directory, { recursive: true, mode: 0o700 })
      .pipe(Effect.andThen(host.lock(readerCacheLock(directory))), Effect.option),
    (ownership) =>
      Option.isSome(ownership)
        ? ownership.value.release.pipe(
            Effect.andThen(removeDroppedCache(directory)),
            Effect.provideService(FileSystem.FileSystem, fileSystem),
            Effect.provideService(DocsHost, host),
            Effect.ignore,
          )
        : Effect.void,
  );
  return Option.isSome(held) ? directory : undefined;
});
