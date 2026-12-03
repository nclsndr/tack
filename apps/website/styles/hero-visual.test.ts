import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./landing.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** Every rule about the strands' lights, outside the media queries. */
const lightRules = [
  ...stylesheet.matchAll(/(?:^|\})\s*([^{}@]*\.fan-light[^{}]*)\{([^}]*)\}/g),
].map(([, selector = "", body = ""]) => ({ lit: selector.includes("[data-lit"), body }));

describe("a strand's light", () => {
  it("has rules for at rest and for lit", () => {
    expect(lightRules.some((rule) => rule.lit === false)).toBe(true);
    expect(lightRules.some((rule) => rule.lit === true)).toBe(true);
  });

  // A delay at rest holds the fade back, and the run then resets before the fade ends: the strand
  // goes out in one frame.
  it("starts to fade at once when its beat ends", () => {
    for (const rule of lightRules.filter(({ lit }) => lit === false)) {
      expect(rule.body).not.toContain("transition-delay");
    }
  });

  it("resets its run only once its fade has ended", () => {
    const [transition] = lightRules.flatMap(({ lit, body }) =>
      lit === false ? [/transition:([^;]*);/.exec(body)?.[1]] : [],
    );
    const fade = /opacity (var\(--[\w-]+\)|\S+)/.exec(transition ?? "")?.[1];
    const reset = /stroke-dashoffset 0s (var\(--[\w-]+\)|\S+)/.exec(transition ?? "")?.[1];
    expect(fade).toBeDefined();
    expect(reset).toBe(fade);
  });
});
