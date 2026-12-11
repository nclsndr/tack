import { expect, it } from "vitest";
import { withSourceErrors } from "./source-errors.ts";

it("leaves the outcome of a command whose catalog carries no sources or reserved-name uses as it is", () => {
  const outcome = { classification: "success", diagnostics: [] } as const;
  expect(withSourceErrors(outcome, {})).toBe(outcome);
});
