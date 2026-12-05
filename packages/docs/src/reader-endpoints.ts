/**
 * The paths of the reader API that carry the corpus to the browser: the engine serves them and the
 * shell fetches them. This module imports nothing, so both the engine and the browser load it.
 */
export const readerEndpoints = {
  /** The slim corpus the reader starts with. */
  boot: "/__tack/boot",
  /** One document whole, named by its `path` query parameter. */
  document: "/__tack/document",
  /** Every document's search text, by path. */
  searchText: "/__tack/search-text",
  /** The server-sent events that bring saved changes. */
  events: "/__tack/events",
} as const;
