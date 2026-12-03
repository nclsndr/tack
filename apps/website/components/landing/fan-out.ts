/** A point of the hero's visual, in its view's units. */
export type Point = { readonly x: number; readonly y: number };

/** A source, written over the strand it starts: its name above, whose it is below. */
type Source = { readonly name: Point; readonly note: Point; readonly align: "start" | "end" };

/**
 * One strand: whose skills it carries, and how far along the way it lies, from its source (0) into
 * the mark, out of it to a place (1), and from the place to an agent (2).
 */
type Strand = {
  readonly d: string;
  readonly of: "team" | "yours";
  readonly stage: 0 | 1 | 2;
};

/**
 * The hero's visual as one set of reins. A strand of the team's and one of yours run into Tack's
 * mark and leave it side by side. Each place holds the pair in a keeper, a leather loop, and lets a
 * pair go to each agent. The bundle leaves as one twisted cord.
 */
export type FanOutLayout = {
  readonly width: number;
  readonly height: number;
  readonly sources: readonly [Source, Source];
  readonly mark: Point & { readonly radius: number };
  readonly strands: ReadonlyArray<Strand>;
  readonly keepers: ReadonlyArray<Point>;
  /** The middle of each place's name, over its keeper. */
  readonly places: ReadonlyArray<Point>;
  /** Where each agent's name starts, place by place. */
  readonly agents: ReadonlyArray<Point>;
  readonly cord: {
    readonly strands: readonly [string, string];
    readonly keeper: Point;
    /** Whether the cord passes its keeper upright, not level. */
    readonly upright: boolean;
    readonly name: Point;
    readonly note: Point;
    readonly align: "start" | "end";
  };
};

/** How far each strand of a pair lies from the pair's middle: the team's above, yours below. */
const sides = [
  { of: "team", offset: -2.25 },
  { of: "yours", offset: 2.25 },
] as const;

/** How far an agent's line lies from its place's, and the first one's place among them. */
const agentGap = 25;
const agentRows = [-1, 0, 1];

/** A curve that leaves and arrives level. */
const level = (from: Point, to: Point) => {
  const middle = (from.x + to.x) / 2;
  return `M ${from.x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}`;
};

/** The pairs that each keeper lets go to its agents, whose names start `gap` after the strands. */
const branches = (keepers: ReadonlyArray<Point>, end: number): ReadonlyArray<Strand> =>
  keepers.flatMap((keeper) =>
    agentRows.flatMap((row) =>
      sides.map(({ of, offset }) => ({
        d: level(
          { x: keeper.x, y: keeper.y + offset },
          { x: end, y: keeper.y + row * agentGap + offset },
        ),
        of,
        stage: 2 as const,
      })),
    ),
  );

/** The names at the ends of `branches`, on the strands' middle. */
const agentNames = (keepers: ReadonlyArray<Point>, end: number) =>
  keepers.flatMap((keeper) =>
    agentRows.map((row) => ({ x: end + 9, y: keeper.y + row * agentGap + 4.5 })),
  );

const placeNames = (keepers: ReadonlyArray<Point>) => keepers.map(({ x, y }) => ({ x, y: y - 17 }));

/** A length of one turn of the cord, and how far its strands swing from its middle. */
const turn = 22;
const swing = 2.6;
const step = 2;

/** The points along a way of straight lines with one rounded corner, and the way's normal there. */
const along = (way: readonly [Point, Point, Point], radius: number) => {
  const [from, corner, to] = way;
  const unit = (one: Point, other: Point) => {
    const length = Math.hypot(other.x - one.x, other.y - one.y);
    return { x: (other.x - one.x) / length, y: (other.y - one.y) / length, length };
  };
  const into = unit(from, corner);
  const out = unit(corner, to);
  const arc = (Math.PI / 2) * radius;
  const first = into.length - radius;
  const total = first + arc + out.length - radius;
  const at = (distance: number) => {
    if (distance <= first) {
      return {
        x: from.x + into.x * distance,
        y: from.y + into.y * distance,
        nx: -into.y,
        ny: into.x,
      };
    }
    if (distance >= first + arc) {
      const rest = distance - first - arc + radius;
      return { x: corner.x + out.x * rest, y: corner.y + out.y * rest, nx: -out.y, ny: out.x };
    }
    const angle = (distance - first) / radius;
    const heading = {
      x: into.x * Math.cos(angle) + out.x * Math.sin(angle),
      y: into.y * Math.cos(angle) + out.y * Math.sin(angle),
    };
    return {
      x:
        corner.x - into.x * radius * (1 - Math.sin(angle)) + out.x * radius * (1 - Math.cos(angle)),
      y:
        corner.y - into.y * radius * (1 - Math.sin(angle)) + out.y * radius * (1 - Math.cos(angle)),
      nx: -heading.y,
      ny: heading.x,
    };
  };
  const count = Math.ceil(total / step);
  return Array.from({ length: count + 1 }, (_, index) => {
    const distance = (total * index) / count;
    return { ...at(distance), distance };
  });
};

const round = (value: number) => Math.round(value * 10) / 10;

/** The cord's two strands, which swing around the way from opposite sides. */
const twist = (way: readonly [Point, Point, Point], radius: number): readonly [string, string] => {
  const points = along(way, radius);
  const strand = (side: 1 | -1) =>
    points
      .map(({ x, y, nx, ny, distance }, index) => {
        const reach = side * swing * Math.sin((distance / turn) * Math.PI * 2);
        return `${index === 0 ? "M" : "L"} ${round(x + nx * reach)} ${round(y + ny * reach)}`;
      })
      .join(" ");
  return [strand(1), strand(-1)];
};

/** Left to right, beside the copy: the sources, the mark, the places, then their agents. */
const wide = (): FanOutLayout => {
  // The mark stands over the gap between the last two messages, where its reins pass.
  const mark = { x: 218, y: 160, radius: 27 };
  const end = 518;
  const keepers = [58, 160, 262].map((y) => ({ x: 372, y }));
  const cordY = 338;
  const sourceAt = (y: number): Source => ({
    name: { x: 0, y: y - 12 },
    note: { x: 0, y: y + 21 },
    align: "start",
  });
  const into = (y: number, offset: number) =>
    `M 0 ${y} H 112 C 172 ${y}, 150 ${mark.y + offset}, ${mark.x - 25} ${mark.y + offset}`;
  return {
    width: 621,
    height: 357,
    sources: [sourceAt(102), sourceAt(218)],
    mark,
    strands: [
      { d: into(102, -8), of: "team", stage: 0 },
      { d: into(218, 8), of: "yours", stage: 0 },
      ...keepers.flatMap((keeper) =>
        sides.map(({ of, offset }) => ({
          d: level({ x: mark.x + 20, y: mark.y + offset }, { x: keeper.x, y: keeper.y + offset }),
          of,
          stage: 1 as const,
        })),
      ),
      ...branches(keepers, end),
    ],
    keepers,
    places: placeNames(keepers),
    agents: agentNames(keepers, end),
    cord: {
      strands: twist(
        [
          { x: mark.x, y: mark.y + 22 },
          { x: mark.x, y: cordY },
          { x: 372, y: cordY },
        ],
        24,
      ),
      keeper: { x: 372, y: cordY },
      upright: false,
      name: { x: 388, y: cordY - 3 },
      note: { x: 388, y: cordY + 16 },
      align: "start",
    },
  };
};

/** Top to bottom, for a phone: the sources side by side, the mark, then the places stacked. */
const tall = (): FanOutLayout => {
  const mark = { x: 177, y: 122, radius: 26 };
  const end = 244;
  const top = 244;
  const turnAt = 24;
  const keepers = [top, top + 92, top + 184].map((y) => ({ x: 120, y }));
  const cordY = 504;
  const into = (from: number, bend: number, x: number) =>
    `M ${from} 38 H ${bend} C ${x} 38, ${x} 64, ${x} ${mark.y - 22}`;
  return {
    width: 354,
    height: 530,
    sources: [
      { name: { x: 0, y: 26 }, note: { x: 0, y: 59 }, align: "start" },
      { name: { x: 354, y: 26 }, note: { x: 354, y: 59 }, align: "end" },
    ],
    mark,
    strands: [
      { d: into(0, 118, mark.x - 8), of: "team", stage: 0 },
      { d: into(354, 236, mark.x + 8), of: "yours", stage: 0 },
      // Each pair comes down the left side, the lowest place's outermost, and turns into its keeper.
      ...keepers.flatMap((keeper, index) =>
        sides.map(({ of, offset }) => {
          const start = mark.x + (1 - index) * 9 - offset;
          const x = 46 - index * 16 - offset;
          const y = keeper.y + offset;
          return {
            d: `M ${start} ${mark.y + 20} C ${start} 200, ${x} 158, ${x} ${top - turnAt} L ${x} ${y - turnAt} Q ${x} ${y} ${x + turnAt} ${y} L ${keeper.x} ${y}`,
            of,
            stage: 1 as const,
          };
        }),
      ),
      ...branches(keepers, end),
    ],
    keepers,
    places: placeNames(keepers),
    agents: agentNames(keepers, end),
    cord: {
      strands: twist(
        [
          { x: mark.x + 22, y: mark.y },
          { x: 345, y: mark.y },
          { x: 345, y: cordY },
        ],
        24,
      ),
      keeper: { x: 345, y: cordY },
      upright: true,
      name: { x: 328, y: cordY - 2 },
      note: { x: 328, y: cordY + 17 },
      align: "end",
    },
  };
};

/** The visual drawn twice: wide beside the copy, and tall for a phone, where it stacks. */
export const fanOutLayouts = { wide: wide(), tall: tall() } as const;
