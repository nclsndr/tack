import { describe, expect, it } from "vitest";
import { layoutReins, reinPath } from "./story-transition.ts";

describe("layoutReins", () => {
  it("hangs one rein per message, evenly around where they leave the mark", () => {
    const xs = layoutReins(3, 1, 400).map((rein) => rein.x);
    expect(xs[1]).toBe(400);
    expect(400 - (xs[0] ?? NaN)).toBe((xs[2] ?? NaN) - 400);
    expect(xs[0]).toBeLessThan(400);
  });

  it("lights the rein of the message the visual shows, and only that one", () => {
    expect(layoutReins(3, 2, 400).map((rein) => rein.lit)).toEqual([false, false, true]);
  });
});

describe("reinPath", () => {
  it("drops straight from the top to the bend, then lands on the saddle", () => {
    const path = reinPath(300, { x: 520, y: 400 }, 120);
    expect(path.startsWith("M 300 0 L 300 120 C 300 ")).toBe(true);
    expect(path.endsWith(", 520 400")).toBe(true);
  });

  it("leaves the bend going down, so it joins the straight part as one line", () => {
    expect(reinPath(300, { x: 520, y: 400 }, 120)).toContain("C 300 260,");
  });
});
