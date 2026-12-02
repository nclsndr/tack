import { booleanFlag } from "@tackup/definitions";

export { booleanFlag, optionalFlag, optionalStringFlag } from "@tackup/definitions";

/** `--details` on a command that removes links: its text view lists every action, not the first ones. */
export const cleanupDetailsFlag = booleanFlag(
  "details",
  "List every cleanup action in the text view, not only the first ones",
);
