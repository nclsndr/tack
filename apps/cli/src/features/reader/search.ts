import { type ReaderSearch, type StateHandle } from "@tackup/definitions";
import { Effect } from "effect";
import { searchDocuments, type ReaderSearchQuery } from "@tackup/reader/search-core";
import { ReaderCorpus } from "../../services/reader-corpus.ts";
import { resolveProjectDocsContext, type DocsSelector } from "../docs/docs-selection.ts";

/** Searches the registered project's attached resources with shared completeness and provenance. */
export const searchReader = Effect.fn("reader.searchReader")(function* (
  state: StateHandle,
  request: ReaderSearchQuery & DocsSelector,
) {
  const { input, setup } = yield* resolveProjectDocsContext(state, request);
  const corpus = yield* (yield* ReaderCorpus).loadProject(input);
  const search: ReaderSearch = {
    project: input.project,
    // An empty setup has nothing to search, which is never complete coverage.
    complete: corpus.complete && setup === undefined,
    issues: corpus.issues,
    ...(setup === undefined ? {} : { setup }),
    ...searchDocuments(corpus.documents, request),
  };
  return search;
});
