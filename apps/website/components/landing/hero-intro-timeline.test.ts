import { describe, expect, it } from "vitest";
import { heroIntro, wordDelay } from "./hero-intro-timeline.ts";

describe("hero intro timeline", () => {
  it("starts the first word at once", () => {
    expect(wordDelay(0)).toBe(0);
  });

  it("starts each word after the one before it, with a gap that shrinks", () => {
    const delays = [0, 1, 2, 3, 4, 5].map(wordDelay);
    const gaps = delays.slice(1).map((delay, index) => delay - (delays[index] ?? 0));
    expect(gaps[0]).toBeCloseTo(heroIntro.wordGap);
    gaps.slice(1).forEach((gap, index) => {
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThan(gaps[index] ?? 0);
    });
  });

  it("keeps a long headline inside its budget", () => {
    expect(wordDelay(40)).toBeLessThan(heroIntro.wordGap / (1 - heroIntro.wordGapDecay));
  });
});
