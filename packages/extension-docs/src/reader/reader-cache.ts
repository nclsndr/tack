import { Effect, FileSystem, Option, Path } from "effect";
import { DocsHost, sha256 } from "@tackup/definitions";

/** POSIX path operations, which hold wherever the reader cache lives. */
const posixPath: Path.Path = Effect.runSync(
  Effect.gen(function* () {
    return yield* Path.Path;
  }).pipe(Effect.provide(Path.layer)),
);

/** The project checkout one reader session serves. */
type ReaderCacheProject = { readonly name: string; readonly root: string };

/**
 * Locates the reader's build cache for one project checkout inside the state directory, so Tack
 * owns it and the checkout stays clean. Each root gets its own directory: Rspack keys the cache on
 * absolute paths, and two worktrees of a project can serve their docs at the same time.
 */
export const readerCacheDirectory = (stateDirectory: string, project: ReaderCacheProject) =>
  posixPath.join(
    stateDirectory,
    "cache",
    "reader",
    `${project.name}-${sha256(project.root).slice(0, 12)}`,
  );

/**
 * Holds the project's reader cache for the rest of the scope, returning its directory. It returns
 * `undefined` when another session holds it or the state cannot hold it: the reader then builds
 * from a private temporary cache, as a cold start, and the session still starts.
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
      .pipe(Effect.andThen(host.lock(posixPath.join(directory, "session.lock"))), Effect.option),
    (ownership) =>
      Option.isSome(ownership) ? ownership.value.release.pipe(Effect.ignore) : Effect.void,
  );
  return Option.isSome(held) ? directory : undefined;
});
