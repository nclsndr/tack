import { Schema } from "effect";

/**
 * Mutation modes published by help and command discovery: `preview-apply` changes nothing without
 * `--apply`; `immediate` persists at once.
 */
export const MutationModeSchema = Schema.Literals([
  "read-only",
  "immediate",
  "preview-apply",
  "execute",
  "conditional",
]);

/** How an operation changes state. */
export type MutationMode = typeof MutationModeSchema.Type;

/**
 * The mode each write reach gives a command. A command that adds or removes a delivery scope (an
 * adapter, a project) carries that scope's links both ways, so both halves of the pair preview.
 */
const modeOfReach = {
  /** It reads and writes nothing. */
  nothing: "read-only",
  /** It changes only intent in the state document, inside a scope that stays; sync delivers it. */
  intent: "immediate",
  /** Links, docs mounts, a source's files, a bundle, deleted records, or a delivery scope. */
  files: "preview-apply",
  /** It takes one record it hands over, such as a review, so the next run takes the next. */
  receipt: "immediate",
  /** It links or unlinks only Tack's own built-in skills at user level, as `init` does. */
  "builtin-links": "immediate",
  /** It runs a declared script. */
  script: "execute",
  /** An interactive session that saves only after the person's review. */
  interactive: "conditional",
} as const satisfies Record<string, MutationMode>;

/** What one run of a command writes, which decides its mode. */
export type WriteReach = keyof typeof modeOfReach;

/** The mode a command's write reach gives it. */
export const modeOf = (writes: WriteReach): MutationMode => modeOfReach[writes];
