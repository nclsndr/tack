import { Context, type Effect } from "effect";
import type { ReaderProjectInput } from "@tackup/docs/search-core";
import type { FigureCheckReport } from "@tackup/docs/figure-check";
import type { FigureCheckError, ReaderSearchError } from "@tackup/docs/errors";

export { FigureCheckError, ReaderSearchError } from "@tackup/docs/errors";

/** A shared registered-project corpus result, derived from the package loader. */
type ReaderProjectCorpus = Awaited<
  ReturnType<typeof import("@tackup/docs/search").loadProjectCorpus>
>;

export type ReaderCorpusService = {
  readonly loadProject: (
    input: ReaderProjectInput,
  ) => Effect.Effect<ReaderProjectCorpus, ReaderSearchError>;
  /** Checks the figures of documents and folders of documents, without a browser. */
  readonly checkFigures: (
    paths: ReadonlyArray<string>,
  ) => Effect.Effect<FigureCheckReport, FigureCheckError>;
};

/** Saved project documents load independently from the browser lifecycle. */
export class ReaderCorpus extends Context.Service<ReaderCorpus, ReaderCorpusService>()(
  "tack/extension-docs/services/reader-corpus/ReaderCorpus",
) {}
