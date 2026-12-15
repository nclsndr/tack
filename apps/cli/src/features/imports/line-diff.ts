/** One line of a diff: kept, removed from the old text, or added by the new one. */
type DiffLine = { readonly kind: " " | "-" | "+"; readonly text: string };

/** Lines of context kept around each change. */
const context = 3;

/** Above this many cells the comparison table is not built, and the old text is replaced whole. */
const maxCells = 4_000_000;

const linesOf = (text: string): ReadonlyArray<string> => {
  if (text.length === 0) return [];
  const lines = text.split("\n");
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
};

/** Every line of both texts in order, from a longest common subsequence of their lines. */
const align = (
  before: ReadonlyArray<string>,
  after: ReadonlyArray<string>,
): ReadonlyArray<DiffLine> => {
  if (before.length * after.length > maxCells)
    return [
      ...before.map((text): DiffLine => ({ kind: "-", text })),
      ...after.map((text): DiffLine => ({ kind: "+", text })),
    ];
  const width = after.length + 1;
  // lengths[i * width + j] is the common subsequence length of before[i..] and after[j..].
  const lengths = new Uint32Array((before.length + 1) * width);
  const lengthAt = (i: number, j: number) => {
    // Coverage skip: every index the table is read at lies inside it.
    /* v8 ignore next -- @preserve */
    return lengths[i * width + j] ?? 0;
  };
  for (let i = before.length - 1; i >= 0; i -= 1)
    for (let j = after.length - 1; j >= 0; j -= 1)
      lengths[i * width + j] =
        before[i] === after[j]
          ? lengthAt(i + 1, j + 1) + 1
          : Math.max(lengthAt(i + 1, j), lengthAt(i, j + 1));
  const lines: Array<DiffLine> = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    const old = before[i];
    const next = after[j];
    if (old !== undefined && next !== undefined && old === next) {
      lines.push({ kind: " ", text: old });
      i += 1;
      j += 1;
    } else if (
      old !== undefined &&
      (next === undefined || lengthAt(i + 1, j) >= lengthAt(i, j + 1))
    ) {
      lines.push({ kind: "-", text: old });
      i += 1;
    } else {
      // Coverage skip: the loop runs while either text has lines, so `next` is set when `old` is not.
      /* v8 ignore next -- @preserve */
      lines.push({ kind: "+", text: next ?? "" });
      j += 1;
    }
  }
  return lines;
};

const range = (start: number, count: number) =>
  count === 1 ? `${start}` : `${count === 0 ? start - 1 : start},${count}`;

/**
 * The unified diff of two texts, as lines: a `@@ -a,b +c,d @@` header before each hunk, then each
 * line led by a space, `-` or `+`. Equal texts give no lines.
 */
export const unifiedDiff = (before: string, after: string): ReadonlyArray<string> => {
  const lines = align(linesOf(before), linesOf(after));
  const changed = lines.flatMap((line, index) => (line.kind === " " ? [] : [index]));
  if (changed.length === 0) return [];
  // Each hunk spans its changes and the context around them; hunks that touch are merged.
  const spans = changed.reduce<Array<{ start: number; end: number }>>((merged, index) => {
    const start = Math.max(0, index - context);
    const end = Math.min(lines.length, index + context + 1);
    const last = merged.at(-1);
    if (last !== undefined && start <= last.end) last.end = Math.max(last.end, end);
    else merged.push({ start, end });
    return merged;
  }, []);
  const counts = (end: number) =>
    lines.slice(0, end).reduce(
      (total, line) => ({
        old: total.old + (line.kind === "+" ? 0 : 1),
        new: total.new + (line.kind === "-" ? 0 : 1),
      }),
      { old: 0, new: 0 },
    );
  return spans.flatMap(({ start, end }) => {
    const preceding = counts(start);
    const hunk = lines.slice(start, end);
    const oldCount = hunk.filter((line) => line.kind !== "+").length;
    const newCount = hunk.filter((line) => line.kind !== "-").length;
    return [
      `@@ -${range(preceding.old + 1, oldCount)} +${range(preceding.new + 1, newCount)} @@`,
      ...hunk.map((line) => `${line.kind}${line.text}`),
    ];
  });
};
