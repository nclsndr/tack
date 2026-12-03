/**
 * The hero's intro, in seconds from the first paint after the page hydrates. The headline is the
 * lead: its words rise out of their line one after another, and the lead paragraph, the buttons,
 * the visual and the messages follow.
 */
export const heroIntro = {
  /** The blueprint sheet fades in under everything. */
  sheet: { delay: 0, duration: 1.4 },
  /** How long one word takes to rise out of its line. */
  wordDuration: 0.9,
  /** The gap between the first two words; each later gap is `wordGapDecay` times the one before. */
  wordGap: 0.1,
  wordGapDecay: 0.8,
  lead: { delay: 0.34, duration: 0.8 },
  actions: { delay: 0.42, duration: 0.8 },
  visual: { delay: 0.48, duration: 0.9 },
  messages: { delay: 0.6, duration: 0.8 },
} as const;

/**
 * When the word at `index` in the headline starts rising. The gaps shrink, so the headline reads as
 * one wave instead of a metronome, and a long headline still finishes within its budget.
 */
export const wordDelay = (index: number) =>
  (heroIntro.wordGap * (1 - heroIntro.wordGapDecay ** index)) / (1 - heroIntro.wordGapDecay);
