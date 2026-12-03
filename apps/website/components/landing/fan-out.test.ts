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

describe.each(Object.entries(fanOutLayouts))("the %s fan-out", (_name, layout) => {
  const { mark, cord } = layout;
  const strandsOf = (stage: number, of: "team" | "yours") =>
    layout.strands.filter((strand) => strand.stage === stage && strand.of === of);

  it("keeps every anchor inside its view", () => {
    const points = [
      ...layout.sources.flatMap((source) => [source.name, source.note]),
      ...layout.keepers,
      ...layout.places,
      ...layout.agents,
      ...layout.strands.flatMap((strand) => [ends(strand.d).from, ends(strand.d).to]),
      cord.keeper,
      cord.name,
      cord.note,
    ];
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(layout.width);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(layout.height);
    }
  });

  it.each(["team", "yours"] as const)(
    "runs one strand of %s from its source into the mark",
    (of) => {
      const strands = strandsOf(0, of);
      expect(strands).toHaveLength(1);
      for (const strand of strands) {
        expect(distance(ends(strand.d).to, mark)).toBeLessThanOrEqual(mark.radius);
      }
    },
  );

  it.each(["team", "yours"] as const)(
    "runs a strand of %s through the keeper of every place to every agent",
    (of) => {
      expect(layout.keepers).toHaveLength(hero.visual.places.length);
      layout.keepers.forEach((keeper) => {
        const into = strandsOf(1, of).filter((strand) => distance(ends(strand.d).to, keeper) < 4);
        const out = strandsOf(2, of).filter((strand) => distance(ends(strand.d).from, keeper) < 4);
        expect(into).toHaveLength(1);
        expect(out).toHaveLength(hero.visual.agents.length);
        for (const strand of into) {
          expect(distance(ends(strand.d).from, mark)).toBeLessThanOrEqual(mark.radius);
        }
      });
    },
  );

  it("names an agent where each pair of strands ends", () => {
    expect(layout.agents).toHaveLength(hero.visual.places.length * hero.visual.agents.length);
    for (const agent of layout.agents) {
      const pair = layout.strands.filter(
        (strand) => strand.stage === 2 && distance(ends(strand.d).to, agent) < 16,
      );
      expect(pair.map((strand) => strand.of).sort()).toEqual(["team", "yours"]);
    }
  });

  it("twists the bundle's cord out of two strands, from the mark to its keeper", () => {
    expect(new Set(cord.strands).size).toBe(2);
    for (const d of cord.strands) {
      expect(distance(ends(d).from, mark)).toBeLessThanOrEqual(mark.radius);
      expect(distance(ends(d).to, cord.keeper)).toBeLessThan(4);
    }
  });
});
