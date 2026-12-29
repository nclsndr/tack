import { Effect, Layer } from "effect";
import { Reader } from "../services/reader.ts";
import { ReaderCorpus } from "../services/reader-corpus.ts";

// The reader loads only for the commands that use it: each module is imported on first use.
const server = Effect.promise(() => import("@tackup/docs/server"));
const corpus = Effect.promise(() => import("@tackup/docs/corpus"));

/**
 * Starts the docs reader with its logs on stderr.
 *
 * @param version - The Tack release that serves it, which the reader shows.
 */
export const readerLayer = (version: string) =>
  Layer.succeed(Reader, {
    start: (options) =>
      server.pipe(
        Effect.flatMap(({ startReader }) =>
          startReader({
            ...options,
            version: version,
            diagnostic: (message) => {
              process.stderr.write(message);
            },
          }),
        ),
      ),
  });

/** Loads a project's saved docs for search, and checks figures and resources, through the reader. */
export const ReaderCorpusLive = Layer.succeed(ReaderCorpus, {
  loadProject: (input, cacheDirectory) =>
    corpus.pipe(
      Effect.flatMap(({ loadProjectForSearch }) => loadProjectForSearch(input, cacheDirectory)),
    ),
  checkFigures: (paths) =>
    corpus.pipe(Effect.flatMap(({ checkFiguresIn }) => checkFiguresIn(paths))),
  checkResource: (resource) =>
    corpus.pipe(Effect.flatMap(({ checkResourceOf }) => checkResourceOf(resource))),
});
