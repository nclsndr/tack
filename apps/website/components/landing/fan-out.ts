/** A box of the hero's visual, in its view's units. */
export type Box = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** One place of the visual, a project or a worktree: where its label sits, and a cell per agent. */
type Row = {
  readonly label: { readonly x: number; readonly y: number };
  readonly cells: ReadonlyArray<Box>;
};

/**
 * The hero's visual as one drawing: the team's source then yours, Tack's mark, a column per agent,
 * a row per place, and the bundle that goes to CI. The wires run from the sources into the mark and
 * from the mark out, under its disc, so they meet it at its edge.
 */
export type FanOutLayout = {
  readonly width: number;
  readonly height: number;
  readonly sources: readonly [Box, Box];
  readonly mark: { readonly x: number; readonly y: number; readonly radius: number };
  /** The middle of each agent's column, and the line its name sits on. */
  readonly columns: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  readonly rows: readonly [Row, Row, Row];
  readonly bundle: Box;
  readonly wires: {
    readonly sources: readonly [string, string];
    readonly agents: ReadonlyArray<string>;
    readonly bundle: string;
  };
};

/** A cell's size and the gap to the next one in its row. */
type Cell = { readonly width: number; readonly height: number; readonly gap: number };

const agentCount = 3;

const cellX = (left: number, cell: Cell, column: number) => left + column * (cell.width + cell.gap);

/** A row of cells, one per agent, with its label above the first one. */
const rowAt = (left: number, top: number, cell: Cell): Row => ({
  label: { x: left, y: top - 8 },
  cells: Array.from({ length: agentCount }, (_, column) => ({
    x: cellX(left, cell, column),
    y: top,
    width: cell.width,
    height: cell.height,
  })),
});

const columnsAt = (left: number, y: number, cell: Cell) =>
  Array.from({ length: agentCount }, (_, column) => ({
    x: cellX(left, cell, column) + cell.width / 2,
    y,
  }));

/** A curve that leaves and arrives level: the wide drawing's wires run left to right. */
const level = (from: readonly [number, number], to: readonly [number, number]) => {
  const middle = (from[0] + to[0]) / 2;
  return `M ${from[0]} ${from[1]} C ${middle} ${from[1]}, ${middle} ${to[1]}, ${to[0]} ${to[1]}`;
};

/** A curve that leaves and arrives upright: the tall drawing's wires run top to bottom. */
const upright = (from: readonly [number, number], to: readonly [number, number]) => {
  const middle = (from[1] + to[1]) / 2;
  return `M ${from[0]} ${from[1]} C ${from[0]} ${middle}, ${to[0]} ${middle}, ${to[0]} ${to[1]}`;
};

/** Left to right, beside the copy: the sources, the mark, then the places in rows. */
const wide = (): FanOutLayout => {
  // The mark stands over the gap between the last two messages, where its reins pass.
  const mark = { x: 218, y: 160, radius: 27 };
  const cell = { width: 90, height: 38, gap: 10 };
  const left = 330;
  const tops = [68, 141, 214] as const;
  const source = { x: 0, width: 144, height: 64 };
  const sources = [
    { ...source, y: 66 },
    { ...source, y: 190 },
  ] as const;
  const bundle = { x: left, y: 300, width: 290, height: 56 };
  return {
    width: 621,
    height: 357,
    sources,
    mark,
    columns: columnsAt(left, 24, cell),
    rows: [rowAt(left, tops[0], cell), rowAt(left, tops[1], cell), rowAt(left, tops[2], cell)],
    bundle,
    wires: {
      sources: [
        level([144, 98], [mark.x - 24, mark.y - 6]),
        level([144, 222], [mark.x - 24, mark.y + 6]),
      ],
      agents: tops.map((top) => level([mark.x + 20, mark.y], [left, top + cell.height / 2])),
      // Off the mark's middle, which the reins to the story leave from.
      bundle: `M ${mark.x + 18} ${mark.y + 12} V 316 Q ${mark.x + 18} 328 ${mark.x + 30} 328 L ${left} 328`,
    },
  };
};

/** Top to bottom, for a phone: the sources side by side, the mark, then the places. */
const tall = (): FanOutLayout => {
  const mark = { x: 160.5, y: 120, radius: 26 };
  const cell = { width: 101, height: 36, gap: 9 };
  const tops = [236, 304, 372] as const;
  const source = { y: 1, width: 156, height: 60 };
  const sources = [
    { ...source, x: 0 },
    { ...source, x: 166 },
  ] as const;
  const bundle = { x: 0, y: 432, width: 321, height: 56 };
  const columns = columnsAt(0, 196, cell);
  return {
    width: 346,
    height: 490,
    sources,
    mark,
    columns,
    rows: [rowAt(0, tops[0], cell), rowAt(0, tops[1], cell), rowAt(0, tops[2], cell)],
    bundle,
    wires: {
      sources: [
        upright([78, 61], [mark.x - 6, mark.y - 22]),
        upright([244, 61], [mark.x + 6, mark.y - 22]),
      ],
      agents: columns.map((column) => upright([mark.x, mark.y + 20], [column.x, 180])),
      bundle: `M ${mark.x + 20} ${mark.y} H 328 Q 340 ${mark.y} 340 ${mark.y + 12} V 448 Q 340 460 328 460 L 321 460`,
    },
  };
};

/** The visual drawn twice: wide beside the copy, and tall for a phone, where it stacks. */
export const fanOutLayouts = { wide: wide(), tall: tall() } as const;
