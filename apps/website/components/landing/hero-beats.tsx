import { useReducedMotion } from "motion/react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { hero } from "./content.ts";

/** How long the visual shows each message, in milliseconds. */
const beatLength = 3600;

/** The last message, which the visual holds under reduced motion. */
const restBeat = hero.messages.length - 1;

/** Which message the hero's visual shows now, and the visitor's hold on it. */
type HeroBeats = {
  /** The message's index. */
  readonly beat: number;
  /** How many messages the visual has shown, so each one replays its light. */
  readonly ticks: number;
  readonly playing: boolean;
  readonly toggle: () => void;
  /** The visual: the beats run only while it is in view. */
  readonly visual: RefObject<HTMLDivElement | null>;
};

const BeatsContext = createContext<HeroBeats>({
  beat: 0,
  ticks: 0,
  playing: false,
  toggle: () => undefined,
  visual: { current: null },
});

/**
 * Runs the hero's beats, one per message, in a loop while the visual is in view, and shares them
 * with the messages and with the reins into the story. Under reduced motion it holds the last one.
 */
export function HeroBeatsProvider({ children }: { readonly children: ReactNode }) {
  const reduced = useReducedMotion() === true;
  // The static page shows the first message, and hydration keeps its attributes, so the hold on the
  // last one waits for the first effect.
  const [still, setStill] = useState(false);
  useEffect(() => setStill(reduced), [reduced]);
  const visual = useRef<HTMLDivElement>(null);
  const [ticks, setTicks] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const element = visual.current;
    if (element === null) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry !== undefined) setInView(entry.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const running = playing && inView && reduced === false;
  useEffect(() => {
    if (running === false) return undefined;
    const timer = setInterval(() => setTicks((count) => count + 1), beatLength);
    return () => clearInterval(timer);
  }, [running]);
  const value = useMemo(
    () => ({
      beat: still === true ? restBeat : ticks % hero.messages.length,
      ticks,
      playing,
      toggle: () => setPlaying((before) => before === false),
      visual,
    }),
    [still, ticks, playing],
  );
  return <BeatsContext.Provider value={value}>{children}</BeatsContext.Provider>;
}

/** The hero's beats. */
export function useHeroBeats() {
  return useContext(BeatsContext);
}
