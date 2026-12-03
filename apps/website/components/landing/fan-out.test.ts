import { describe, expect, it } from "vitest";
import { hero } from "./content.ts";
import { fanOutLayouts, type Point } from "./fan-out.ts";

/** The first and last point of a path made of absolute commands. */
const ends = (d: string): { readonly from: Point; readonly to: Point } => {
  const numbers = (d.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number);
  const [x = NaN, y = NaN] = numbers;
  const [toX = NaN, toY = NaN] = numbers.slice(-2);
  return { from: { x, y }, to: { x: toX, y: toY } };
};

const between = (value: number, one: number, other: number) =>
  value >= Math.min(one, other) && value <= Math.max(one, other);

/** Whether a straight, upright or level line passes through the point. */
const passes = (d: string, { x, y }: Point) => {
  const { from, to } = ends(d);
  return between(x, from.x, to.x) && between(y, from.y, to.y);
};

describe.each(Object.entries(fanOutLayouts))("the %s fan-out", (_name, layout) => {
  const { mark, bundle, wires } = layout;
  const fromMark = ({ x, y }: Point) => Math.hypot(x - mark.x, y - mark.y);

  it("keeps every anchor inside its view", () => {
    const points = [
      ...layout.sources.flatMap((source) => [source.name, source.note, source.start]),
      ...layout.agents,
      ...layout.places,
      ...layout.crossings,
      { x: bundle.x, y: bundle.y },
      { x: bundle.x + bundle.width, y: bundle.y + bundle.height },
    ];
    for (const point of points) {
      expect(between(point.x, 0, layout.width)).toBe(true);
      expect(between(point.y, 0, layout.height)).toBe(true);
    }
  });

  it("runs a wire from each source into the mark", () => {
    layout.sources.forEach((source, index) => {
      const wire = ends(wires.sources[index] ?? "");
      expect(wire.from).toEqual(source.start);
      expect(fromMark(wire.to)).toBeLessThanOrEqual(mark.radius);
    });
  });

  it("carries each wire out of the mark on into a line of the grid", () => {
    expect(wires.agents).toHaveLength(wires.runs.length);
    wires.agents.forEach((d, index) => {
      expect(fromMark(ends(d).from)).toBeLessThanOrEqual(mark.radius);
      const run = ends(wires.runs[index] ?? "").from;
      const { to } = ends(d);
      expect(to.x).toBe(run.x);
      // A phone's line breaks for the agent's name between the two.
      expect(run.y - to.y).toBeLessThanOrEqual(40);
    });
  });

  it("buckles each place to each agent where their lines cross", () => {
    expect(layout.crossings).toHaveLength(hero.visual.places.length * hero.visual.agents.length);
    for (const crossing of layout.crossings) {
      expect(wires.runs.filter((run) => passes(run, crossing))).toHaveLength(1);
      expect(wires.guides.filter((guide) => passes(guide, crossing))).toHaveLength(1);
    }
  });

  it("names every agent and every place once", () => {
    expect(layout.agents).toHaveLength(hero.visual.agents.length);
    expect(layout.places).toHaveLength(hero.visual.places.length);
  });

  it("runs the bundle's wire from the mark to the edge of the bundle, clear of the grid", () => {
    const wire = ends(wires.bundle);
    expect(fromMark(wire.from)).toBeLessThanOrEqual(mark.radius);
    expect([bundle.x, bundle.x + bundle.width]).toContain(wire.to.x);
    expect(between(wire.to.y, bundle.y, bundle.y + bundle.height)).toBe(true);
    for (const crossing of layout.crossings) expect(crossing.y).toBeLessThan(bundle.y);
  });
});
