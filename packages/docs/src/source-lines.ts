import type { SourceReference } from "./types.ts";

/** The text split last, and its lines. */
let last: { text: string; lines: readonly string[] } | undefined;

/**
 * The lines of a text, split once for a run of calls on the same text: the loader slices every
 * block of a document in turn, and splitting the whole document for each block made a load grow
 * with the square of the document size. Only the last text is kept, so nothing accumulates.
 */
function linesOf(text: string): readonly string[] {
  if (last?.text !== text) last = { text, lines: text.split(/\r?\n/) };
  return last.lines;
}

/** A block's id: the physical range it was cut from. */
export const blockId = (reference: SourceReference): string =>
  `${reference.path}:${reference.startLine}:${reference.endLine}`;

/** The lines a reference names in a text, joined with `\n`, as saved but for line endings. */
export function physicalSlice(text: string, reference: SourceReference): string {
  return linesOf(text)
    .slice(reference.startLine - 1, reference.endLine)
    .join("\n");
}
