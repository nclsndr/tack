/** Finds where a reader's comment is in a page as it is now, from what the reader saw. */
import type { ReviewBatch } from "@tackup/definitions";
import type { SourceBlock } from "./types.ts";

type Anchor = ReviewBatch["comments"][number]["anchor"];

/** What the browser knows of the place a comment is on. */
export type DraftedPlace = {
  readonly target: ReviewBatch["comments"][number]["target"];
  readonly block: { readonly id: string; readonly version: string };
  readonly quote?: Anchor["quote"];
  readonly figure?: { readonly id?: string };
};

/** A place found again: how, and in which block. */
export type FoundPlace = {
  readonly status: Anchor["status"];
  readonly block: SourceBlock | undefined;
};

/** How much of a quote's context must match for words found away from their block to count. */
const enoughContext = 6;

/** A quote this long is its own evidence, whatever is around it now. */
const longQuote = 24;

/** The letters and digits of `text`, so blank space, marks and punctuation do not matter. */
const words = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "");

/** The same words in a block's Markdown: without its tags, link targets and footnote marks. */
const authoredWords = (raw: string) =>
  words(
    raw
      .replace(/<[^>]*>/g, "")
      .replace(/\]\([^)]*\)/g, "]")
      .replace(/\[\^[^\]]*\]/g, ""),
  );

/** How many characters `left` and `right` share, counted from their ends (`fromEnd`) or starts. */
const shared = (left: string, right: string, fromEnd: boolean) => {
  const length = Math.min(left.length, right.length);
  const at = (text: string, index: number) =>
    fromEnd === true ? text[text.length - 1 - index] : text[index];
  const differs = Array.from({ length }, (_, index) => index).find(
    (index) => at(left, index) !== at(right, index),
  );
  return differs ?? length;
};

/** Where `needle` starts in `text`. */
const occurrences = (text: string, needle: string): readonly number[] => {
  const found: number[] = [];
  // A loop: a short needle occurs thousands of times in a long page.
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) found.push(at);
  return found;
};

/** The first line a block id of the form `path:start:end` names; 0 for another form. */
const firstLine = (id: string) => Number(/:(\d+):\d+$/.exec(id)?.[1] ?? 0);

/** How many lines `block` starts from the line the reader saw the comment's block on. */
const distance = (block: SourceBlock, drafted: DraftedPlace) =>
  Math.abs(block.source.startLine - firstLine(drafted.block.id));

type Place = { readonly block: SourceBlock; readonly score: number };

/** The best of some places: the most shared context, then the nearest, then the later. */
const best = (places: readonly Place[], drafted: DraftedPlace) =>
  places.reduce<Place | undefined>((kept, place) => {
    if (kept === undefined || place.score > kept.score) return place;
    if (place.score < kept.score) return kept;
    return distance(place.block, drafted) <= distance(kept.block, drafted) ? place : kept;
  }, undefined);

/** Every place a quote's words are in the page, with how much of its context is around them. */
function placesOf(
  blocks: readonly SourceBlock[],
  quote: NonNullable<Anchor["quote"]>,
  textOf: (block: SourceBlock) => string,
): readonly Place[] {
  const exact = words(quote.exact);
  if (exact === "") return [];
  const prefix = words(quote.prefix);
  const suffix = words(quote.suffix);
  const texts = blocks.map(textOf);
  const starts: number[] = [];
  // A loop: a running sum over every block of a page, for every comment.
  let length = 0;
  for (const text of texts) {
    starts.push(length);
    length += text.length;
  }
  const page = texts.join("");
  return occurrences(page, exact).flatMap((at) => {
    const block = blocks[starts.findLastIndex((start) => start <= at)];
    // Coverage skip: the first block starts at 0, so every place is in a block.
    /* v8 ignore next -- @preserve */
    if (block === undefined) return [];
    return [
      {
        block,
        score:
          shared(page.slice(0, at), prefix, true) +
          shared(page.slice(at + exact.length), suffix, false),
      },
    ];
  });
}

/** The block that holds a comment's quote now, when its words and enough of its context are found. */
function quoted(blocks: readonly SourceBlock[], drafted: DraftedPlace): SourceBlock | undefined {
  const { quote } = drafted;
  if (quote === undefined) return undefined;
  const available = words(quote.prefix).length + words(quote.suffix).length;
  const isEvidence = ({ block, score }: Place) =>
    words(quote.exact).length >= longQuote ||
    score >= Math.min(available, distance(block, drafted) === 0 ? 1 : enoughContext);
  return [
    (block: SourceBlock) => authoredWords(block.raw),
    (block: SourceBlock) => words(block.readable),
  ]
    .map((textOf) => best(placesOf(blocks, quote, textOf), drafted))
    .find((place) => place !== undefined && isEvidence(place) === true)?.block;
}

/** Whether `block` authors the figure with `id`. */
const holdsFigure = (block: SourceBlock, id: string) =>
  [`id="${id}"`, `id='${id}'`, `id={"${id}"}`].some((text) => block.raw.includes(text));

/** Whether at least half of the words of `text` are in `block`. */
const resembles = (block: SourceBlock, text: string) => {
  const seen = text
    .split(/\s+/)
    .map(words)
    .filter((word) => word !== "");
  const now = words(block.readable) + authoredWords(block.raw);
  return seen.filter((word) => now.includes(word)).length * 2 >= seen.length && seen.length > 0;
};

/**
 * Where a comment's block is now: `current` on the same lines with the same text, `moved` when the
 * same text sits elsewhere, `edited` when the text changed but its figure, its quote, or a block
 * that resembles it on the same line is found, `stale` when nothing is.
 */
export function anchorOf(blocks: readonly SourceBlock[], drafted: DraftedPlace): FoundPlace {
  const { id, version } = drafted.block;
  const current = blocks.find((block) => block.id === id && block.version === version);
  if (current !== undefined) return { status: "current", block: current };
  const equal = blocks.filter((block) => block.version === version);
  if (equal.length > 0) {
    const { quote } = drafted;
    const scored =
      quote === undefined
        ? []
        : placesOf(blocks, quote, (block) => authoredWords(block.raw)).filter(({ block }) =>
            equal.includes(block),
          );
    const moved = best([...equal.map((block) => ({ block, score: 0 })), ...scored], drafted);
    return { status: "moved", block: moved?.block };
  }
  const figureId = drafted.figure?.id;
  const edited =
    blocks.find((block) => figureId !== undefined && holdsFigure(block, figureId)) ??
    quoted(blocks, drafted) ??
    blocks.find(
      (block) =>
        drafted.target !== "text" &&
        drafted.quote !== undefined &&
        distance(block, drafted) === 0 &&
        resembles(block, drafted.quote.exact) === true,
    );
  return { status: edited === undefined ? "stale" : "edited", block: edited };
}
