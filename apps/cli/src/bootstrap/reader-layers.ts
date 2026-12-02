import { Effect, Layer } from "effect";
import { Reader } from "@tackup/extension-docs/services/reader";
import { ReaderCorpus } from "@tackup/extension-docs/services/reader-corpus";
import { currentVersionReport } from "../version.ts";

// The reader loads only for the commands that use it: each module is imported on first use.
const server = Effect.promise(() => import("@tackup/reader/server"));
const corpus = Effect.promise(() => import("@tackup/reader/corpus"));

/** Starts the docs reader, telling it which Tack release serves it, with its logs on stderr. */
export const ReaderLive = Layer.succeed(Reader, {
  start: (options) =>
    server.pipe(
      Effect.flatMap(({ startReader }) =>
        startReader({
          ...options,
          version: currentVersionReport().stamp,
          diagnostic: (message) => {
            process.stderr.write(message);
          },
        }),
      ),
    ),
});

/** Loads a project's saved docs for search, and checks figures, through the reader. */
export const ReaderCorpusLive = Layer.succeed(ReaderCorpus, {
  loadProject: (input) =>
    corpus.pipe(Effect.flatMap(({ loadProjectForSearch }) => loadProjectForSearch(input))),
  checkFigures: (paths) =>
    corpus.pipe(Effect.flatMap(({ checkFiguresIn }) => checkFiguresIn(paths))),
});
