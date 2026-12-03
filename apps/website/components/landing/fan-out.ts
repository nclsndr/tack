/** A point of the hero's visual, in its view's units. */
export type Point = { readonly x: number; readonly y: number };

/** Which side of its point a text lies on. */
type Align = "start" | "middle" | "end";

/** A source, written over the line it starts: its name above, whose it is below. */
type Source = {
  readonly wire: string;
  readonly name: Point;
  readonly note: Point;
  readonly align: Align;
};

/** A place, drawn as one lane of a track around the mark, and where its name sits. */
type Lane = { readonly d: string; readonly radius: number; readonly name: Point };

/** An agent, drawn as a line from the mark across every lane, and where its name sits. */
type Spoke = { readonly d: string; readonly name: Point };

/** Where an agent crosses a place: a short arc for the team's skills and one for yours. */
type Link = Point & { readonly team: string; readonly yours: string };

/**
 * The hero's visual as the track of the story plate. The team's line and yours run into Tack's
 * mark, at the middle. Each place is a lane around it and each agent a line across the lanes, with
 * a link where they cross. The bundle's dashed line leaves beside the track, for CI.
 */
export type FanOutLayout = {
  readonly width: number;
  readonly height: number;
  readonly sources: readonly [Source, Source];
  readonly mark: Point & { readonly radius: number };
  readonly lanes: ReadonlyArray<Lane>;
  readonly laneAlign: Align;
  readonly spokes: ReadonlyArray<Spoke>;
  readonly spokeAlign: Align;
  readonly links: ReadonlyArray<Link>;
  readonly bundle: {
    readonly wire: string;
    readonly name: Point;
    readonly note: Point;
    readonly align: Align;
  };
};

const round = (value: number) => Math.round(value * 100) / 100;

/** The point at `radius` from `middle`, at an angle in degrees, clockwise from the right. */
const polar = (middle: Point, radius: number, angle: number): Point => ({
  x: round(middle.x + radius * Math.cos((angle * Math.PI) / 180)),
  y: round(middle.y + radius * Math.sin((angle * Math.PI) / 180)),
});

const line = (from: Point, to: Point) => `M ${from.x} ${from.y} L ${to.x} ${to.y}`;

/** An arc around `middle`, clockwise. */
const arc = (middle: Point, radius: number, start: number, end: number) => {
  const from = polar(middle, radius, start);
  const to = polar(middle, radius, end);
  return `M ${from.x} ${from.y} A ${radius} ${radius} 0 0 1 ${to.x} ${to.y}`;
};

/** How far a link's arcs lie from their lane, and how far each reaches along it. */
const linkGap = 3.5;
const linkReach = 11;

const linksOf = (
  mark: Point,
  radii: ReadonlyArray<number>,
  angles: ReadonlyArray<number>,
): ReadonlyArray<Link> =>
  radii.flatMap((radius) =>
    angles.map((angle) => {
      const reach = ((linkReach / radius) * 180) / Math.PI;
      return {
        ...polar(mark, radius, angle),
        team: arc(mark, radius + linkGap, angle - reach, angle + reach),
        yours: arc(mark, radius - linkGap, angle - reach, angle + reach),
      };
    }),
  );

const move = (point: Point, x: number, y: number): Point => ({
  x: round(point.x + x),
  y: round(point.y + y),
});

/** Left to right, beside the copy: the sources, then the track opening to the right. */
const wide = (): FanOutLayout => {
  // The mark stands over the gap between the last two messages, where its reins pass.
  const mark = { x: 218, y: 198, radius: 27 };
  const radii = [150, 235, 320];
  const angles = [-31, -8.5, 14];
  const sourceAt = (y: number, offset: number): Source => ({
    wire: `M 0 ${y} H 112 C 168 ${y}, 152 ${mark.y + offset}, ${mark.x - 25} ${mark.y + offset}`,
    name: { x: 0, y: y - 12 },
    note: { x: 0, y: y + 21 },
    align: "start",
  });
  const bundle = polar(mark, 196, 58);
  return {
    width: 621,
    height: 392,
    sources: [sourceAt(138, -8), sourceAt(258, 8)],
    mark,
    lanes: radii.map((radius) => ({
      d: arc(mark, radius, -37, 24),
      radius,
      name: move(polar(mark, radius, 24), 0, 20),
    })),
    laneAlign: "middle",
    spokes: angles.map((angle) => ({
      d: line(polar(mark, 20, angle), polar(mark, 338, angle)),
      name: move(polar(mark, 348, angle), 0, 5),
    })),
    spokeAlign: "start",
    links: linksOf(mark, radii, angles),
    bundle: {
      wire: line(polar(mark, 20, 58), bundle),
      name: move(bundle, 14, 2),
      note: move(bundle, 14, 21),
      align: "start",
    },
  };
};

/** Top to bottom, for a phone: the sources side by side, then the track opening downward. */
const tall = (): FanOutLayout => {
  const mark = { x: 173, y: 122, radius: 26 };
  const width = 346;
  const radii = [100, 165, 230];
  // Left to right on the page, so against the clock.
  const angles = [118, 90, 62];
  const bundleY = 446;
  const into = (from: number, bend: number, x: number) =>
    `M ${from} 38 H ${bend} C ${x} 38, ${x} 64, ${x} ${mark.y - 22}`;
  return {
    width,
    height: 462,
    sources: [
      {
        wire: into(0, 118, mark.x - 8),
        name: { x: 0, y: 26 },
        note: { x: 0, y: 59 },
        align: "start",
      },
      {
        wire: into(width, width - 118, mark.x + 8),
        name: { x: width, y: 26 },
        note: { x: width, y: 59 },
        align: "end",
      },
    ],
    mark,
    lanes: radii.map((radius) => ({
      d: arc(mark, radius, 52, 128),
      radius,
      name: move(polar(mark, radius, 128), 10, -10),
    })),
    laneAlign: "end",
    spokes: angles.map((angle) => ({
      d: line(polar(mark, 20, angle), polar(mark, 246, angle)),
      name: move(polar(mark, 246, angle), 0, 19),
    })),
    spokeAlign: "middle",
    links: linksOf(mark, radii, angles),
    bundle: {
      wire: `M ${mark.x + 20} ${mark.y} H 327 Q 343 ${mark.y} 343 ${mark.y + 16} V ${bundleY - 16} Q 343 ${bundleY} 327 ${bundleY} L 316 ${bundleY}`,
      name: { x: 302, y: bundleY - 4 },
      note: { x: 302, y: bundleY + 14 },
      align: "end",
    },
  };
};

/** The visual drawn twice: wide beside the copy, and tall for a phone, where it stacks. */
export const fanOutLayouts = { wide: wide(), tall: tall() } as const;
