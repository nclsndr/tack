/** A point of the hero's visual, in its view's units. */
export type Point = { readonly x: number; readonly y: number };

/** A source, written over the line it starts: its name above, whose it is below. */
type Source = {
  readonly start: Point;
  readonly name: Point;
  readonly note: Point;
  readonly align: "start" | "end";
};

/**
 * The hero's visual as one drafted drawing. The team's line and yours run into Tack's mark. From
 * it, lines fan out into a grid: one axis is the agents, the other the places, and a buckle sits
 * where each place meets each agent. The bundle's dashed line leaves for CI. The lines into and out
 * of the mark end at its edge or under its disc.
 */
export type FanOutLayout = {
  readonly width: number;
  readonly height: number;
  readonly sources: readonly [Source, Source];
  readonly mark: Point & { readonly radius: number };
  /** The middle of each agent's name. */
  readonly agents: ReadonlyArray<Point>;
  /** Where each place's name starts. */
  readonly places: ReadonlyArray<Point>;
  /** Where each place meets each agent, place by place. */
  readonly crossings: ReadonlyArray<Point>;
  readonly bundle: Point & { readonly width: number; readonly height: number };
  readonly wires: {
    readonly sources: readonly [string, string];
    /** From the mark to the grid. */
    readonly agents: ReadonlyArray<string>;
    /** The grid's lines that carry on from those, along which the light travels. */
    readonly runs: ReadonlyArray<string>;
    /** The grid's other lines. */
    readonly guides: ReadonlyArray<string>;
    readonly bundle: string;
  };
};

const line = (from: Point, to: Point) => `M ${from.x} ${from.y} L ${to.x} ${to.y}`;

/** A curve that leaves and arrives level. */
const level = (from: Point, to: Point) => {
  const middle = (from.x + to.x) / 2;
  return `M ${from.x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}`;
};

/** A curve that leaves and arrives upright. */
const upright = (from: Point, to: Point) => {
  const middle = (from.y + to.y) / 2;
  return `M ${from.x} ${from.y} C ${from.x} ${middle}, ${to.x} ${middle}, ${to.x} ${to.y}`;
};

/** The points where each place of `ys` meets each agent of `xs`, place by place. */
const crossingsOf = (xs: ReadonlyArray<number>, ys: ReadonlyArray<number>) =>
  ys.flatMap((y) => xs.map((x) => ({ x, y })));

/** Left to right, beside the copy: the sources, the mark, then a line per place. */
const wide = (): FanOutLayout => {
  // The mark stands over the gap between the last two messages, where its reins pass.
  const mark = { x: 218, y: 160, radius: 27 };
  const width = 621;
  const left = 326;
  const columns = [434, 514, 594];
  const rows = [82, 160, 238];
  const sourceAt = (y: number) => ({
    start: { x: 3, y },
    name: { x: 0, y: y - 12 },
    note: { x: 0, y: y + 21 },
    align: "start" as const,
  });
  const sources = [sourceAt(98), sourceAt(222)] as const;
  const into = (source: Source, y: number) =>
    `M ${source.start.x} ${source.start.y} H 124 C 172 ${source.start.y}, 160 ${y}, ${mark.x - 25} ${y}`;
  return {
    width,
    height: 352,
    sources,
    mark,
    agents: columns.map((x) => ({ x, y: 30 })),
    places: rows.map((y) => ({ x: left, y: y - 11 })),
    crossings: crossingsOf(columns, rows),
    bundle: { x: left, y: 292, width: width - left, height: 56 },
    wires: {
      sources: [into(sources[0], mark.y - 8), into(sources[1], mark.y + 8)],
      agents: rows.map((y) => level({ x: mark.x + 20, y: mark.y }, { x: left, y })),
      runs: rows.map((y) => line({ x: left, y }, { x: width, y })),
      guides: columns.map((x) => line({ x, y: 42 }, { x, y: 260 })),
      bundle: `M ${mark.x} ${mark.y + 20} V 304 Q ${mark.x} 320 ${mark.x + 16} 320 L ${left} 320`,
    },
  };
};

/** Top to bottom, for a phone: the sources side by side, the mark, then a line per agent. */
const tall = (): FanOutLayout => {
  const mark = { x: 173, y: 122, radius: 26 };
  const width = 346;
  const right = 330;
  const columns = [134, 218, 302];
  const rows = [256, 320, 384];
  const sources = [
    { start: { x: 3, y: 38 }, name: { x: 0, y: 26 }, note: { x: 0, y: 59 }, align: "start" },
    {
      start: { x: width - 3, y: 38 },
      name: { x: width, y: 26 },
      note: { x: width, y: 59 },
      align: "end",
    },
  ] as const;
  const into = (source: Source, bend: number, x: number) =>
    `M ${source.start.x} ${source.start.y} H ${bend} C ${x} ${source.start.y}, ${x} 64, ${x} ${mark.y - 22}`;
  return {
    width,
    height: 500,
    sources,
    mark,
    agents: columns.map((x) => ({ x, y: 210 })),
    places: rows.map((y) => ({ x: 0, y: y - 11 })),
    crossings: crossingsOf(columns, rows),
    bundle: { x: 0, y: 436, width: right, height: 56 },
    wires: {
      sources: [into(sources[0], 118, mark.x - 8), into(sources[1], width - 118, mark.x + 8)],
      agents: columns.map((x) => upright({ x: mark.x, y: mark.y + 20 }, { x, y: 192 })),
      runs: columns.map((x) => line({ x, y: 222 }, { x, y: 408 })),
      guides: rows.map((y) => line({ x: 0, y }, { x: right - 8, y })),
      bundle: `M ${mark.x + 20} ${mark.y} H 329 Q 345 ${mark.y} 345 ${mark.y + 16} V 448 Q 345 464 ${right} 464`,
    },
  };
};

/** The visual drawn twice: wide beside the copy, and tall for a phone, where it stacks. */
export const fanOutLayouts = { wide: wide(), tall: tall() } as const;
