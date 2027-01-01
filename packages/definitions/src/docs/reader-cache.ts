import { sha256 } from "../shared/index.ts";

/** The project root one reader session serves. */
export type ReaderCacheProject = { readonly name: string; readonly root: string };

/** The folders that hold the reader caches, by path from the state directory, outermost first. */
export const readerCacheFolders = ["cache", "cache/reader"] as const;

/** The folder of the state directory that holds one reader cache per project root. */
export const readerCachesDirectory = (stateDirectory: string) =>
  `${stateDirectory}/${readerCacheFolders[1]}`;

const rootDigest = (root: string) => sha256(root).slice(0, 12);

/**
 * Locates the reader's build cache for one project root inside the state directory, so Tack owns
 * it and the root stays clean. Each root gets its own directory: Rspack keys the cache on absolute
 * paths, and two roots of a project can serve their docs at the same time. A reader session holds
 * it; search, list and page lookup only read it.
 */
export const readerCacheDirectory = (stateDirectory: string, project: ReaderCacheProject) =>
  `${readerCachesDirectory(stateDirectory)}/${project.name}-${rootDigest(project.root)}`;

/** The project name and the root digest a reader cache's folder name holds; none for another name. */
const cacheNameParts = (folder: string) => {
  const [, name, digest] = /^(.+)-([0-9a-f]{12})$/.exec(folder) ?? [];
  return name === undefined || digest === undefined ? undefined : { name, digest };
};

/** Whether a folder name is one {@link readerCacheDirectory} gives a cache. */
export const isReaderCache = (folder: string) => cacheNameParts(folder) !== undefined;

/**
 * Whether the reader cache in `folder` is of `project`: it holds the project's name, also for a
 * root that left the project, or the digest of one of its roots, as a cache written before the
 * project was renamed does. A root belongs to one project at a time.
 */
export const isReaderCacheOf = (
  folder: string,
  project: { readonly name: string; readonly roots: ReadonlyArray<string> },
) => {
  const parts = cacheNameParts(folder);
  return (
    parts !== undefined &&
    (parts.name === project.name || project.roots.some((root) => rootDigest(root) === parts.digest))
  );
};

/** The lock of the reader session that holds the cache in `directory`. */
export const readerCacheLock = (directory: string) => `${directory}/session.lock`;

/**
 * The file that marks the cache in `directory` as dropped: its project is no longer registered. A
 * command writes it before it tries the lock, and a session looks for it after it releases the lock,
 * so one of the two removes the cache, whichever comes first.
 */
export const readerCacheDropped = (directory: string) => `${directory}/dropped`;
