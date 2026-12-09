import { sha256 } from "@tackup/definitions";

/** The project root one reader session serves. */
export type ReaderCacheProject = { readonly name: string; readonly root: string };

/**
 * Locates the reader's build cache for one project root inside the state directory, so Tack owns
 * it and the root stays clean. Each root gets its own directory: Rspack keys the cache on absolute
 * paths, and two roots of a project can serve their docs at the same time. A reader session holds
 * it; search, list and page lookup only read it.
 */
export const readerCacheDirectory = (stateDirectory: string, project: ReaderCacheProject) =>
  `${stateDirectory}/cache/reader/${project.name}-${sha256(project.root).slice(0, 12)}`;
