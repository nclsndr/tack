import { expect, it } from "vitest";
import { errorText } from "./error-text.ts";

it.each([
  [new Error("The page is gone."), "The page is gone."],
  ["plain text", "plain text"],
  [undefined, "undefined"],
])("words the thrown value %j", (thrown, text) => {
  expect(errorText(thrown)).toBe(text);
});
