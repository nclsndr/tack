/** Compares strings by JavaScript code units without locale-sensitive behavior. */
export const compareCodeUnits = (left: string, right: string) =>
  left < right ? -1 : left > right ? 1 : 0;
