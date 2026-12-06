/**
 * Every path of the reader API: the engine serves them and the browser calls them. This module
 * imports nothing, so both the engine and the browser load it.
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
  /** The revision served, the last failure and the checkout, checked every second. */
  status: "/__tack/status",
  /** The whole corpus, loaded again from saved files. */
  corpus: "/__tack/corpus",
  /** Reads or saves the review drafts of one page. */
  reviewDrafts: "/__tack/review/drafts",
  /** Sends the review of one page. */
  review: "/__tack/review",
  /** The text to copy for selected blocks. */
  copy: "/__tack/copy",
  /** The editor address of a file and line. */
  editor: "/__tack/editor",
} as const;

/** The reader actions a page posts, with the session token. */
export type ReaderAction = (typeof readerEndpoints)["reviewDrafts" | "review" | "copy" | "editor"];
