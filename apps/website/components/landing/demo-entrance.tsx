import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { corners, ease } from "./drafting-sheet.tsx";

/** The share of the window that must be in view before it stands up and the session plays. */
const inViewShare = 0.35;

/**
 * The demo window's entrance. It lies back on the sheet under a drafting lamp, hinged on its top
 * edge, until a share of it is in view; then it comes upright, drafting marks close in on its
 * corners, a light runs once along its top edge and `onLanded` runs.
 */
export function WindowEntrance({
  onLanded,
  children,
}: {
  readonly onLanded: () => void;
  readonly children: ReactNode;
}) {
  const still = useReducedMotion() === true;
  return (
    <motion.div
      className="demo-stage"
      initial={still ? "here" : "away"}
      whileInView="here"
      viewport={{ once: true, amount: inViewShare }}
      onViewportEnter={onLanded}
    >
      <span className="demo-lamp" aria-hidden="true" />
      <motion.div
        className="demo-standing"
        data-intro=""
        variants={{
          away: { opacity: 0.6, transform: "rotateX(16deg) scale(0.94)" },
          here: {
            opacity: 1,
            transform: "rotateX(0deg) scale(1)",
            transition: { duration: 0.9, ease },
          },
        }}
      >
        {children}
        <span className="demo-edge" aria-hidden="true" data-intro-accent="">
          <motion.span
            variants={{
              away: { opacity: 0, transform: "translateX(-100%)" },
              here: {
                opacity: [0, 1, 1, 0],
                transform: [
                  "translateX(-100%)",
                  "translateX(40%)",
                  "translateX(220%)",
                  "translateX(300%)",
                ],
                transition: {
                  duration: 1.2,
                  delay: 0.5,
                  ease: "easeInOut",
                  times: [0, 0.2, 0.75, 1],
                },
              },
            }}
          />
        </span>
      </motion.div>
      {corners.map((corner) => (
        <motion.span
          key={corner.name}
          className="drafting-mark"
          aria-hidden="true"
          data-corner={corner.name}
          data-intro=""
          variants={{
            away: { opacity: 0, transform: `translate(${corner.x}px, ${corner.y}px)` },
            here: {
              opacity: 1,
              transform: "translate(0px, 0px)",
              transition: { duration: 0.6, delay: 0.4, ease },
            },
          }}
        />
      ))}
    </motion.div>
  );
}
