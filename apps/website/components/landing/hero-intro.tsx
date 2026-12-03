import { motion, useReducedMotion, type Transition } from "motion/react";
import type { ReactNode } from "react";
import { ease, SheetGrid } from "./drafting-sheet.tsx";
import { heroIntro, wordDelay } from "./hero-intro-timeline.ts";

/**
 * A transition for one part of the intro. Under reduced motion every part is already at rest: the
 * stylesheet pins the end state, and this skips the timing too.
 */
function useIntroTransition(transition: Transition): Transition {
  return useReducedMotion() === true ? { duration: 0, delay: 0 } : transition;
}

/**
 * What the page shows without the intro: under reduced motion, and without JavaScript, every part
 * that the intro or the scroll moves is drawn at rest. Each part marks itself with `data-intro`,
 * and each one-off accent with `data-intro-accent`.
 */
const atRest = [
  "[data-intro]{opacity:1!important;transform:none!important}",
  "[data-intro-accent]{display:none!important}",
].join("");

/** Draws the hero at rest when the browser runs no JavaScript, so nothing waits for the intro. */
export function IntroFallback() {
  return (
    <noscript>
      <style>{atRest}</style>
    </noscript>
  );
}

/** The blueprint sheet under the hero, which fades in first. */
export function HeroSheet() {
  const transition = useIntroTransition({ ...heroIntro.sheet, ease: "linear" });
  return (
    <motion.div
      aria-hidden="true"
      data-intro=""
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={transition}
    >
      <SheetGrid className="hero-sheet" />
    </motion.div>
  );
}

/**
 * The headline, one line per sentence, with each word rising out of its line. Screen readers get
 * the headline whole, from the label.
 */
export function HeroHeadline({ id, text }: { readonly id: string; readonly text: string }) {
  const lines = text.split(/(?<=\.) /);
  let next = 0;
  const words = lines.map((line) => line.split(" ").map((word) => ({ word, index: next++ })));
  return (
    <h1 id={id} aria-label={text}>
      {words.map((line, row) => (
        <span key={row} className="landing-hero-line" aria-hidden="true">
          {line.map(({ word, index }) => (
            <HeadlineWord key={index} word={word} index={index} />
          ))}
        </span>
      ))}
    </h1>
  );
}

/** One word of the headline, in a mask it rises out of. */
function HeadlineWord({ word, index }: { readonly word: string; readonly index: number }) {
  const transition = useIntroTransition({
    delay: wordDelay(index),
    duration: heroIntro.wordDuration,
    ease,
  });
  return (
    <>
      <span className="hero-word">
        <motion.span
          className="hero-word-ink"
          data-intro=""
          initial={{ transform: "translateY(108%)" }}
          animate={{ transform: "translateY(0%)" }}
          transition={transition}
        >
          {word}
        </motion.span>
      </span>{" "}
    </>
  );
}

/** A part that follows the headline: it fades in and rises a short way into place. */
export function HeroFollow({
  part,
  className,
  children,
}: {
  readonly part: "lead" | "actions" | "visual" | "messages";
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const transition = useIntroTransition({ ...heroIntro[part], ease });
  return (
    <motion.div
      className={className}
      data-intro=""
      initial={{ opacity: 0, transform: "translateY(14px)" }}
      animate={{ opacity: 1, transform: "translateY(0px)" }}
      transition={transition}
    >
      {children}
    </motion.div>
  );
}
