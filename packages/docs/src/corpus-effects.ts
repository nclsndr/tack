import { Effect } from "effect";
import { ReaderConfigurationError } from "./config.ts";
import { readerCacheKey } from "./corpus/cache-key.ts";
import { createCorpusLoader } from "./corpus/loader.ts";
import { buildCacheOf, readOnlyCorpusStore } from "./corpus/store.ts";
import { FigureCheckError, ReaderSearchError } from "./corpus-errors.ts";
import { checkFigures, type FigureCheckReport } from "./figures/check.ts";
import { loadProjectCorpus } from "./project-corpus.ts";
import { checkReaderResource, type ResourceRefusal } from "./resource-config.ts";
import type { ReaderProjectCorpus, ReaderProjectInput, ReaderResource } from "./types.ts";

export type { ResourceRefusal };

/**
 * Loads a project's saved docs for search. Search reads plain Markdown, so a broken render module
 * must not hide a hit. Invalid reader settings, or another fault the project must fix, fail as
 * `configuration`, any other failure as `read`.
 *
 * @param cacheDirectory - The project's reader cache, which a reader session wrote: each page whose
 *   files did not change since is rebuilt from the facts kept there instead of analyzed. The load
 *   reads it without holding it and never writes it.
 */
export const loadProjectForSearch = (
  input: ReaderProjectInput,
  cacheDirectory?: string,
): Effect.Effect<ReaderProjectCorpus, ReaderSearchError> =>
  Effect.tryPromise({
    try: () =>
      loadProjectCorpus(input, {
        renderModules: "skip",
        ...(cacheDirectory === undefined
          ? {}
          : {
              loader: createCorpusLoader({
                store: readOnlyCorpusStore(buildCacheOf(cacheDirectory), readerCacheKey),
              }),
            }),
      }),
    // Coverage skip: the load reports each resource's failure as an issue; only an internal fault rejects.
    /* v8 ignore next -- @preserve */
    catch: (error) =>
      new ReaderSearchError({
        kind: error instanceof ReaderConfigurationError ? "configuration" : "read",
        message:
          error instanceof Error ? error.message : "The saved reader corpus could not be loaded.",
      }),
  });

/**
 * Checks the figures of pages and folders of pages, without a browser. A path that does
 * not exist fails as `path`, the caller's mistake; any other failure as `read`.
 */
export const checkFiguresIn = (
  paths: ReadonlyArray<string>,
): Effect.Effect<FigureCheckReport, FigureCheckError> =>
  Effect.tryPromise({
    try: () => checkFigures(paths),
    catch: (error) =>
      new FigureCheckError({
        kind:
          typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"
            ? "path"
            : "read",
        // Coverage skip: the check rejects only with an Error; a thrown value is the fallback.
        /* v8 ignore next -- @preserve */
        message: error instanceof Error ? error.message : "The documents could not be checked.",
      }),
  });

/**
 * Checks the reader settings of one docs resource with the rules a load applies, and loads no page.
 * It succeeds with why the reader refuses them, or `undefined` when it accepts them.
 */
export const checkSettingsOf = (
  resource: ReaderResource,
): Effect.Effect<ResourceRefusal | undefined> =>
  Effect.promise(() => checkReaderResource(resource));
