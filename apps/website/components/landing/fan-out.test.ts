import { describe, expect, it } from "vitest";
import { fanOutLayouts, type Box } from "./fan-out.ts";

const overlaps = (one: Box, other: Box) =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;

/** The first and last point of a path made of absolute commands. */
const ends = (d: string) => {
  const numbers = (d.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number);
  return { from: numbers.slice(0, 2), to: numbers.slice(-2) };
};

const onEdge = (box: Box, [x = NaN, y = NaN]: ReadonlyArray<number>) =>
  (x === box.x || x === box.x + box.width || y === box.y || y === box.y + box.height) &&
  x >= box.x &&
  x <= box.x + box.width &&
  y >= box.y &&
  y <= box.y + box.height;

describe.each(Object.entries(fanOutLayouts))("the %s fan-out", (_name, layout) => {
  const boxes = [
    ...layout.sources,
    ...layout.rows.flatMap((row) => row.cells),
    layout.bundle,
    {
      x: layout.mark.x - layout.mark.radius,
      y: layout.mark.y - layout.mark.radius,
      width: layout.mark.radius * 2,
      height: layout.mark.radius * 2,
    },
  ];

  it("keeps every box inside its view, clear of the others", () => {
    boxes.forEach((box, index) => {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
      expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
      boxes.slice(index + 1).forEach((other) => expect(overlaps(box, other)).toBe(false));
    });
  });

  it("runs a wire from each source into the mark", () => {
    layout.sources.forEach((source, index) => {
      const wire = ends(layout.wires.sources[index] ?? "");
      expect(onEdge(source, wire.from)).toBe(true);
      const [x = NaN, y = NaN] = wire.to;
      expect(Math.hypot(x - layout.mark.x, y - layout.mark.y)).toBeLessThanOrEqual(
        layout.mark.radius,
      );
    });
  });

  it("runs the bundle's wire from the mark to the edge of the bundle's box", () => {
    const wire = ends(layout.wires.bundle);
    const [x = NaN, y = NaN] = wire.from;
    expect(Math.hypot(x - layout.mark.x, y - layout.mark.y)).toBeLessThanOrEqual(
      layout.mark.radius,
    );
    expect(onEdge(layout.bundle, wire.to)).toBe(true);
  });

  it("gives every place a cell per agent", () => {
    expect(layout.rows).toHaveLength(3);
    for (const row of layout.rows) expect(row.cells).toHaveLength(layout.columns.length);
  });
});
