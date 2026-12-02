/** How many characters `left` and `right` share, counted from their ends (`fromEnd`) or starts. */
export function shared(left: string, right: string, fromEnd: boolean): number {
  const length = Math.min(left.length, right.length);
  const at = (text: string, index: number) =>
    text.charCodeAt(fromEnd === true ? text.length - 1 - index : index);
  let count = 0;
  // A loop: it stops at the first difference, and runs for every copy of a quote.
  while (count < length && at(left, count) === at(right, count)) count += 1;
  return count;
}

/** Where `needle` starts in `text`. */
export function occurrences(text: string, needle: string): readonly number[] {
  const found: number[] = [];
  // A loop: a short needle occurs thousands of times in a long page.
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) found.push(at);
  return found;
}

/** How much of a quote's context must match for words found away from their block to count. */
export const enoughContext = 6;

/** A quote this long is its own evidence, whatever is around it now. */
export const longQuote = 24;
