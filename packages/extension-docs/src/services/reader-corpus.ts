import { Context, type Effect } from "effect";
import type { ReaderProjectInput } from "@tackup/docs/search-core";
import type { ResourceRefusal } from "@tackup/docs/corpus";
import type { FigureCheckReport } from "@tackup/docs/figure-check";
import type { FigureCheckError, ReaderSearchError } from "@tackup/docs/errors";

export { FigureCheckError, ReaderSearchError } from "@tackup/docs/errors";

/** A shared registered-project corpus result, derived from the package loader. */
type ReaderProjectCorpus = Awaited<
  ReturnType<typeof import("@tackup/docs/search").loadProjectCorpus>
>;

export type ReaderCorpusService = {
  /**
   * Loads a project's saved docs. With the project's reader cache, each page whose files did not
   * change since a reader session kept its facts there is rebuilt from them; the cache is only read.
   */
  readonly loadProject: (
    input: ReaderProjectInput,
    cacheDirectory?: string,
  ) => Effect.Effect<ReaderProjectCorpus, ReaderSearchError>;
  /** Checks the figures of documents and folders of documents, without a browser. */
  readonly checkFigures: (
    paths: ReadonlyArray<string>,
  ) => Effect.Effect<FigureCheckReport, FigureCheckError>;
  /** Why the reader refuses a docs resource for its settings, or `undefined` when it accepts them. */
  readonly checkSettings: (
    resource: ReaderProjectInput["resources"][number],
  ) => Effect.Effect<ResourceRefusal | undefined>;
};

/** Saved project documents load independently from the browser lifecycle. */
export class ReaderCorpus extends Context.Service<ReaderCorpus, ReaderCorpusService>()(
  "tack/extension-docs/services/reader-corpus/ReaderCorpus",
) {}
