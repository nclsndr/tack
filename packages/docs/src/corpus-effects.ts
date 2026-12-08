import { Effect } from "effect";
import { ReaderConfigurationError } from "./config.ts";
import { FigureCheckError, ReaderSearchError } from "./corpus-errors.ts";
import { checkFigures, type FigureCheckReport } from "./figures/check.ts";
import { loadProjectCorpus } from "./project-corpus.ts";
import type { ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";

/**
 * Loads a project's saved docs for search. Search reads plain Markdown, so a broken render module
 * must not hide a hit. Invalid reader settings, or another fault the project must fix, fail as
 * `configuration`, any other failure as `read`.
 */
export const loadProjectForSearch = (
  input: ReaderProjectInput,
): Effect.Effect<ReaderProjectCorpus, ReaderSearchError> =>
  Effect.tryPromise({
    try: () => loadProjectCorpus(input, { renderModules: "skip" }),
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
 * Checks the figures of documents and folders of documents, without a browser. A path that does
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
