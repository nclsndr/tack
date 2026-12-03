import { compareCodeUnits } from "../shared/ordering.ts";

/** The distinct values in code-unit order, as a check lists its subjects. */
export const sorted = (values: Iterable<string>) => [...new Set(values)].sort(compareCodeUnits);

/** A count with its noun, plural unless the count is one. */
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** A check that could not observe its area. */
export const skippedCheck = <const Id extends string>(id: Id, message: string) => ({
  id,
  outcome: "skipped" as const,
  message,
});
