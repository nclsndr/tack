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

const distance = (one: Point, other: Point) => Math.hypot(one.x - other.x, one.y - other.y);

/** How far a point lies off the straight line between a path's ends. */
const off = (d: string, point: Point) => {
  const { from, to } = ends(d);
  return distance(from, point) + distance(point, to) - distance(from, to);
};

describe.each(Object.entries(fanOutLayouts))("the %s fan-out", (_name, layout) => {
  const { mark } = layout;

  it("keeps every anchor inside its view", () => {
    const points = [
      ...layout.sources.flatMap((source) => [ends(source.wire).from, source.name, source.note]),
      ...layout.lanes.flatMap((lane) => [ends(lane.d).from, ends(lane.d).to, lane.name]),
      ...layout.spokes.flatMap((spoke) => [ends(spoke.d).to, spoke.name]),
      ends(layout.bundle.wire).to,
      layout.bundle.name,
      layout.bundle.note,
    ];
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(layout.width);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(layout.height);
    }
  });

  it("runs the sources into the mark, and the spokes and the bundle out of it", () => {
    for (const source of layout.sources) {
      expect(distance(ends(source.wire).to, mark)).toBeLessThanOrEqual(mark.radius);
    }
    for (const d of [...layout.spokes.map((spoke) => spoke.d), layout.bundle.wire]) {
      expect(distance(ends(d).from, mark)).toBeLessThanOrEqual(mark.radius);
    }
  });

  it("lays a lane per place around the mark, each wider than the last", () => {
    expect(layout.lanes).toHaveLength(hero.visual.places.length);
    layout.lanes.forEach((lane, index) => {
      expect(distance(ends(lane.d).from, mark)).toBeCloseTo(lane.radius, 0);
      expect(distance(ends(lane.d).to, mark)).toBeCloseTo(lane.radius, 0);
      expect(lane.radius).toBeGreaterThan(layout.lanes[index - 1]?.radius ?? mark.radius);
    });
  });

  it("runs a spoke per agent across every lane", () => {
    expect(layout.spokes).toHaveLength(hero.visual.agents.length);
    for (const spoke of layout.spokes) {
      for (const lane of layout.lanes) {
        expect(distance(ends(spoke.d).to, mark)).toBeGreaterThan(lane.radius);
      }
    }
  });

  it("links both sources where each agent crosses each place, the team's on the outside", () => {
    expect(layout.links).toHaveLength(layout.lanes.length * layout.spokes.length);
    layout.links.forEach((link) => {
      const lane = layout.lanes.find(({ radius }) => Math.abs(radius - distance(link, mark)) < 1);
      expect(lane).toBeDefined();
      expect(layout.spokes.filter((spoke) => off(spoke.d, link) < 0.1)).toHaveLength(1);
      const reach = (d: string) => distance(ends(d).from, mark);
      expect(reach(link.team)).toBeGreaterThan(lane?.radius ?? NaN);
      expect(reach(link.yours)).toBeLessThan(lane?.radius ?? NaN);
    });
  });
});
