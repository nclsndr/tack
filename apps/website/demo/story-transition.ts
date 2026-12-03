/** How far apart the reins hang, in pixels: narrow enough to pass between the hero's messages. */
const reinGap = 8;

/** One rein: where it hangs, and whether the visual shows its message now. */
type Rein = { readonly x: number; readonly lit: boolean };

/** The reins, one per message of the hero, evenly around `x`, where they leave the mark. */
export const layoutReins = (count: number, lit: number, x: number): ReadonlyArray<Rein> =>
  Array.from({ length: count }, (_, index) => ({
    x: x + (index - (count - 1) / 2) * reinGap,
    lit: index === lit,
  }));

/**
 * A rein's path: straight down from `x` at the top of its box to `bend`, then a curve that lands
 * on `target`, so a rein that starts in the box above it meets it as one line.
 */
export const reinPath = (
  x: number,
  target: { readonly x: number; readonly y: number },
  bend: number,
) => {
  const handle = bend + (target.y - bend) / 2;
  return `M ${x} 0 L ${x} ${bend} C ${x} ${handle}, ${target.x} ${handle}, ${target.x} ${target.y}`;
};
