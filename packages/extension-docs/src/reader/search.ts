import { DocsHost, type ReaderSearch, type StateHandle } from "@tackup/definitions";
import { Effect } from "effect";
import { searchPages, type ReaderSearchQuery } from "@tackup/docs/search-core";
import { loadCachedProject } from "./reader-cache.ts";
import {
  resolveProjectDocsContextFrom,
  settingsFor,
  type DocsSelector,
} from "../docs-selection.ts";
import { docsMountPathOf, mountPathOf } from "../docs-resource.ts";

/**
 * Searches the registered project's attached resources with shared completeness and provenance.
 * Each hit names its document's path through the resource's mount, beside the source file.
 */
export const searchReader = Effect.fn("reader.searchReader")(function* (
  state: StateHandle,
  request: ReaderSearchQuery & DocsSelector,
) {
  const reader = yield* (yield* DocsHost).read(state);
  const catalog = yield* reader.catalog;
  const { input, setup } = yield* resolveProjectDocsContextFrom(reader, catalog, request);
  const corpus = yield* loadCachedProject(state, input);
  const settings = settingsFor(reader, input.project.name);
  const found = searchPages(corpus.pages, request);
  const mountPathIn = (resource: {
    readonly sourceRegistrationId: string;
    readonly name: string;
  }) => {
    const mount = docsMountPathOf(settings, catalog.labels, resource);
    return mount._tag === "mount" ? mountPathOf(mount) : undefined;
  };
  const search: ReaderSearch = {
    project: input.project,
    // An empty setup has nothing to search, which is never complete coverage.
    complete: corpus.complete && setup === undefined,
    issues: corpus.issues,
    ...(setup === undefined ? {} : { setup }),
    ...found,
    hits: found.hits.map((hit) => {
      const { resource } = hit.document;
      const mount = resource === undefined ? undefined : mountPathIn(resource);
      return mount === undefined
        ? hit
        : {
            ...hit,
            document: { ...hit.document, mountPath: `${mount}/${hit.document.relativePath}` },
          };
    }),
  };
  return search;
});
