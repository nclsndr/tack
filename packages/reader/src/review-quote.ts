import type { Quote } from "./review-drafts.ts";
import { enoughContext, longQuote, occurrences, shared } from "./text-match.ts";

/** Elements whose text is the reader's own or a reader's words, never the document's. */
const chrome =
  "[data-reader-controls],[data-review-ui],textarea,input,select,button,style,script,svg title";

/** How many characters of context a quote keeps on each side. */
const contextLength = 32;

/** The document text under an element, with the text nodes it is made of and where each starts. */
export type DocumentText = {
  readonly nodes: readonly Text[];
  readonly starts: readonly number[];
  readonly text: string;
};

/** Reads the document text of `root` once, without the reader's own controls. */
export function documentText(root: Element): DocumentText {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) =>
      node instanceof Element
        ? node.matches(chrome) === true
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP
        : NodeFilter.FILTER_ACCEPT,
  });
  const nodes: Text[] = [];
  const starts: number[] = [];
  let length = 0;
  // A tree walker is an iterator, and the starts are a running sum over every text node of a page.
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
    // Coverage skip: the walker only accepts text nodes; the check narrows their type.
    /* v8 ignore else -- @preserve */
    if (node instanceof Text) {
      nodes.push(node);
      starts.push(length);
      length += node.data.length;
    }
  return { nodes, starts, text: nodes.map((node) => node.data).join("") };
}

/** Whether a change of `node` changes the document, and not the reader's own controls. */
export const isDocument = (node: Node): boolean =>
  (node instanceof Element ? node : node.parentElement)?.closest(chrome) === null;

/** The words an element shows, shortened to what names it. */
export const excerpt = (element: Element): string =>
  documentText(element)
    .nodes.map((node) => node.data)
    // Text of two elements is two words, except before the punctuation that ends a sentence.
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/ (?=[.,;:!?)])/g, "")
    .trim()
    .slice(0, 200);

/**
 * The words of a selected range, without blank space around them, with their context from the
 * document text of `root`, and the element their first character is in.
 *
 * @returns `undefined` when the range holds no document words.
 */
export function quoteOf(
  range: Range,
  root: Element,
): { readonly quote: Quote; readonly element: Element | null } | undefined {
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
  const from = offsetOf(range.startContainer, range.startOffset);
  const picked = text.slice(from, offsetOf(range.endContainer, range.endOffset));
  const exact = picked.trim();
  if (exact === "") return undefined;
  const start = from + picked.indexOf(exact);
  const end = start + exact.length;
  return {
    quote: {
      exact,
      prefix: text.slice(Math.max(0, start - contextLength), start),
      suffix: text.slice(end, end + contextLength),
    },
    element: nodes[starts.findLastIndex((at) => at <= start)]?.parentElement ?? null,
  };
}

/** Where a comment was: its block's id and content hash, as the reader saw them. */
type Place = { readonly id: string; readonly version: string };

/** Where an element's text starts and ends in the document text. */
const spanOf = ({ nodes, starts }: DocumentText, element: Element) => {
  const first = nodes.findIndex((node) => element.contains(node));
  const last = nodes.findLastIndex((node) => element.contains(node));
  const node = nodes[last];
  return {
    start: starts[first] ?? 0,
    end: node === undefined ? 0 : (starts[last] ?? 0) + node.data.length,
  };
};

/**
 * Finds a quote in the document text of `root` again, after a reload or an edit. A block with the
 * content the reader saw holds it; without one, each copy of the exact words is a candidate, the one
 * whose surroundings match its context best wins, and words with other surroundings are not it.
 *
 * @returns The range, or `null` when the words are gone.
 */
export function findQuote(
  root: Element,
  documentWords: DocumentText,
  quote: Quote,
  place: Place,
): Range | null {
  const { nodes, starts, text } = documentWords;
  const blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-source-id]"));
  const same = blocks.filter((block) => block.dataset["sourceVersion"] === place.version);
  const own = blocks.filter((block) => block.dataset["sourceId"] === place.id);
  const spans = (elements: readonly Element[]) =>
    elements.map((element) => spanOf(documentWords, element));
  const inside = (areas: ReturnType<typeof spans>, at: number) =>
    areas.some(({ start, end }) => at >= start && at < end);
  const ownAreas = spans(own);
  const sameOwn = same.filter((block) => own.includes(block));
  const sameAreas = spans(sameOwn.length > 0 ? sameOwn : same);
  const available = quote.prefix.length + quote.suffix.length;
  const copies = occurrences(text, quote.exact).map((at) => ({
    at,
    score:
      shared(text.slice(Math.max(0, at - contextLength), at), quote.prefix, true) +
      shared(
        text.slice(at + quote.exact.length, at + quote.exact.length + contextLength),
        quote.suffix,
        false,
      ),
  }));
  const unchanged = copies.filter(({ at }) => inside(sameAreas, at));
  const candidates =
    unchanged.length > 0
      ? unchanged
      : copies.filter(
          ({ at, score }) =>
            quote.exact.length >= longQuote ||
            score >= Math.min(available, inside(ownAreas, at) === true ? 1 : enoughContext),
        );
  const best = candidates.reduce<(typeof copies)[number] | undefined>(
    (winner, copy) => (winner === undefined || copy.score > winner.score ? copy : winner),
    undefined,
  )?.at;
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
