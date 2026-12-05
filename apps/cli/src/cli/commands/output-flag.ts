import { booleanFlag } from "@tackup/definitions";

/** Explicit opt-in to the version 1 machine envelope. */
export const jsonFlag = booleanFlag(
  "json",
  "Print the version 1 JSON envelope; few commands, such as status, sync and doctor, have a stable payload",
);
