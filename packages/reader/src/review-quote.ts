import type { ReviewQuoteSchema } from "@tackup/definitions";

/** A W3C-style text quote: the words, with a little context on each side to tell copies apart. */
export type Quote = typeof ReviewQuoteSchema.Type;

/** Elements whose text is the reader's own, never the document's. */
const chrome = "[data-reader-controls],[data-review-ui]";

/** How many characters of context a quote keeps on each side. */
const contextLength = 32;

/** The document text nodes under `root`, without the reader's own controls. */
function textNodes(root: Element): readonly Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(chrome) === null
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const nodes: Text[] = [];
  // A tree walker is an iterator; this loop is its only reading.
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
    // Coverage skip: the walker only shows text nodes; the check narrows their type.
    /* v8 ignore else -- @preserve */
    if (node instanceof Text) nodes.push(node);
  return nodes;
}

/** The document text of `root`, with where each of its text nodes starts in it. */
function documentText(root: Element) {
  const nodes = textNodes(root);
  const placed = nodes.reduce<{ readonly starts: readonly number[]; readonly text: string }>(
    (sofar, node) => ({
      starts: [...sofar.starts, sofar.text.length],
      text: sofar.text + node.data,
    }),
    { starts: [], text: "" },
  );
  return { nodes, ...placed };
}

/** The quote of a selected range, with its context from the document text of `root`. */
export function quoteOf(range: Range, root: Element): Quote {
  const { nodes, starts, text } = documentText(root);
  const offsetOf = (container: Node, offset: number) => {
    const index = nodes.findIndex((node) => node === container);
    if (index !== -1) return (starts[index] ?? 0) + offset;
    // The boundary sits on an element or in the reader's controls: count the text before it.
    const boundary = document.createRange();
    boundary.setStart(container, offset);
    return nodes
      .filter((node) => boundary.comparePoint(node, node.data.length) <= 0)
      .reduce((length, node) => length + node.data.length, 0);
  };
  const start = offsetOf(range.startContainer, range.startOffset);
  const end = offsetOf(range.endContainer, range.endOffset);
  return {
    exact: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - contextLength), start),
    suffix: text.slice(end, end + contextLength),
  };
}

/** How many characters the start of `left` shares with the start of `right`. */
const shared = (left: string, right: string) => {
  const differs = Array.from(left).findIndex((character, index) => character !== right[index]);
  return differs === -1 ? left.length : differs;
};
const reversed = (text: string) => Array.from(text).toReversed().join("");

/** Where `words` start in `text`, from `from` on. */
const occurrences = (text: string, words: string, from: number): readonly number[] => {
  const at = text.indexOf(words, from);
  return at === -1 ? [] : [at, ...occurrences(text, words, at + 1)];
};

/**
 * Finds a quote in the document text of `root` again, after a reload or an edit: each copy of the
 * exact words is a candidate, and the one whose surroundings match its context best wins.
 *
 * @returns The range, or `null` when the words are gone.
 */
export function findQuote(root: Element, quote: Quote): Range | null {
  const { nodes, starts, text } = documentText(root);
  const score = (at: number) =>
    shared(reversed(quote.prefix), reversed(text.slice(Math.max(0, at - contextLength), at))) +
    shared(quote.suffix, text.slice(at + quote.exact.length));
  const best = occurrences(text, quote.exact, 0).reduce<number | undefined>(
    (winner, at) => (winner === undefined || score(at) > score(winner) ? at : winner),
    undefined,
  );
  if (best === undefined) return null;
  // The start is in the last node that starts at or before it, the end in the last one before it.
  const first = starts.findLastIndex((start) => start <= best);
  const last = starts.findLastIndex((start) => start < best + quote.exact.length);
  const from = nodes[first];
  const to = nodes[last];
  // Coverage skip: a quote found in the text lies in the nodes that make it.
  /* v8 ignore next -- @preserve */
  if (from === undefined || to === undefined) return null;
  const range = document.createRange();
  range.setStart(from, best - (starts[first] ?? 0));
  range.setEnd(to, best + quote.exact.length - (starts[last] ?? 0));
  return range;
}
