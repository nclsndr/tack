import type { ReaderDocument } from "./types.ts";

/**
 * The content version of a text: it changes with the text, so a block's version keeps live edits
 * from producing stale citations.
 */
export function contentVersion(text: string): string {
  // A loop, not split and reduce: this hashes every block of every document on each corpus load.
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619) >>> 0;
  return hash.toString(36);
}

/**
 * The content version of a page: what its files hold, also the ones it imports, so a comment knows
 * the page changed.
 */
export function pageContentVersion({
  source,
  blocks,
}: Pick<ReaderDocument, "source" | "blocks">): string {
  return contentVersion(JSON.stringify([source, ...blocks.map(({ version }) => version)]));
}
