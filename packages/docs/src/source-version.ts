import type { ReaderDocument } from "./types.ts";

/** Identifies a block's exact authored contents so live edits cannot produce stale citations. */
export function sourceVersion(text: string): string {
  // A loop, not split and reduce: this hashes every block of every document on each corpus load.
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619) >>> 0;
  return hash.toString(36);
}

/** Identifies what a page's files hold, also the ones it imports, so a comment knows the page changed. */
export function pageVersion({ source, blocks }: Pick<ReaderDocument, "source" | "blocks">): string {
  return sourceVersion(JSON.stringify([source, ...blocks.map(({ version }) => version)]));
}
