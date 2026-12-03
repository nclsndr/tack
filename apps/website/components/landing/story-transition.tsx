import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState, type RefObject } from "react";
import { layoutReins, reinPath } from "../../demo/story-transition.ts";
import { hero, story } from "./content.ts";
import { ease } from "./drafting-sheet.tsx";
import { useHeroBeats } from "./hero-beats.tsx";

/** The saddle, where the reins land: the middle of the plate part the "fit" beat lights. */
const saddle = (() => {
  // The second beat is the fit: the saddle on the horse.
  const { region } = story.beats[1];
  return { x: (region.left + region.width / 2) / 100, y: (region.top + region.height / 2) / 100 };
})();

/** Measures with `measure` now, and again whenever `element`, the hero or the plate resizes. */
function useMeasured<Value>(
  element: RefObject<HTMLElement | null>,
  measure: (box: HTMLElement, origin: DOMRect) => Value | undefined,
) {
  const [value, setValue] = useState<Value>();
  useEffect(() => {
    const box = element.current;
    const origin = document.querySelector(".hero-visual-origin");
    if (box === null || origin === null) return undefined;
    const update = () => setValue(measure(box, origin.getBoundingClientRect()));
    update();
    const observer = new ResizeObserver(update);
    [box, document.querySelector(".landing-hero"), box.querySelector(".story-plate")].forEach(
      (part) => {
        if (part !== null) observer.observe(part);
      },
    );
    return () => observer.disconnect();
    // `measure` reads the layout alone, so the first one stands for every render's.
  }, [element]);
  return value;
}

/** A rein draws in brass over `draw` seconds after `delay`, holds, then gives way to its blue. */
const reinDraw = { draw: 0.6, hold: 0.9, fade: 0.8 } as const;

/** One rein, drawn from `d`: blue, and drawn again in brass when the visual shows its message. */
function Rein({
  d,
  lit,
  run,
  delay,
}: {
  readonly d: string;
  readonly lit: boolean;
  readonly run: number;
  readonly delay: number;
}) {
  const still = useReducedMotion() === true;
  const length = reinDraw.draw + reinDraw.hold + reinDraw.fade;
  return (
    <>
      <path className="rein" d={d} />
      {lit === true && still === false ? (
        <motion.path
          key={run}
          className="rein"
          data-lit="true"
          d={d}
          initial={{ pathLength: 0, opacity: 1 }}
          animate={{ pathLength: 1, opacity: [1, 1, 0] }}
          transition={{
            pathLength: { duration: reinDraw.draw, delay, ease },
            opacity: {
              duration: length,
              delay,
              times: [0, (reinDraw.draw + reinDraw.hold) / length, 1],
            },
          }}
        />
      ) : null}
    </>
  );
}

/**
 * The reins across the seam: one per message, they leave Tack's mark in the hero's visual, pass
 * between the messages and carry on in the story frame, which picks them up at the same places.
 * They sit in the story's stage but reach up behind the hero.
 */
export function ReinsSeam({ stage }: { readonly stage: RefObject<HTMLElement | null> }) {
  const { beat, ticks } = useHeroBeats();
  const from = useMeasured(stage, (box, origin) => {
    const outer = box.getBoundingClientRect();
    return { x: origin.left - outer.left, height: outer.top - origin.top };
  });
  if (from === undefined) return null;
  return (
    <svg
      className="transition-seam"
      aria-hidden="true"
      style={{ top: -from.height, height: from.height }}
    >
      {layoutReins(hero.messages.length, beat, from.x).map((rein) => (
        <Rein
          key={rein.x}
          d={`M ${rein.x} 0 L ${rein.x} ${from.height}`}
          lit={rein.lit}
          run={ticks}
          delay={0}
        />
      ))}
    </svg>
  );
}

/**
 * The reins in the pinned story frame, behind the heading and over the plate: they come down from
 * the top of the frame where the seam left them, bend over the plate and land on the saddle, whose
 * buckle beats once per message.
 */
export function ReinsFrame({ frame }: { readonly frame: RefObject<HTMLElement | null> }) {
  const { beat, ticks } = useHeroBeats();
  const box = useMeasured(frame, (element, origin) => {
    const plate = element.querySelector(".story-plate")?.getBoundingClientRect();
    if (plate === undefined) return undefined;
    const outer = element.getBoundingClientRect();
    const top = plate.top - outer.top;
    return {
      x: origin.left - outer.left,
      width: outer.width,
      height: outer.height,
      target: {
        x: plate.left - outer.left + plate.width * saddle.x,
        y: top + plate.height * saddle.y,
      },
      bend: Math.max(0, top - 24),
    };
  });
  if (box === undefined) return null;
  const buckle = { left: box.target.x, top: box.target.y };
  return (
    <div className="transition-frame" aria-hidden="true">
      <svg viewBox={`0 0 ${box.width} ${box.height}`}>
        {layoutReins(hero.messages.length, beat, box.x).map((rein) => (
          <Rein
            key={rein.x}
            d={reinPath(rein.x, box.target, box.bend)}
            lit={rein.lit}
            run={ticks}
            delay={0.35}
          />
        ))}
      </svg>
      <span className="rein-buckle" style={buckle} />
      {ticks > 0 ? (
        <motion.span
          key={ticks}
          className="rein-buckle"
          data-lit="true"
          data-intro-accent=""
          style={buckle}
          initial={{ opacity: 0, transform: "scale(0.6)" }}
          animate={{ opacity: [0, 1, 0], transform: ["scale(0.6)", "scale(1.8)", "scale(2.6)"] }}
          transition={{ duration: 0.9, delay: 0.8, ease: "easeOut" }}
        />
      ) : null}
    </div>
  );
}
