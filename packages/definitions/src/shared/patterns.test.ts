import { Result, Schema } from "effect";
import { expect, it } from "vitest";
import { patternCheck, patternGlob } from "./patterns.ts";

/** Why the check of `list` refuses `pattern`, or undefined when it takes it. */
const refusal = (pattern: string, list: "include" | "exclude") =>
  Result.match(Schema.decodeUnknownResult(Schema.String.check(patternCheck(list)))(pattern), {
    onFailure: ({ message }) => message,
    onSuccess: () => undefined,
  });

it.each([
  ["git", "git/**"],
  ["git/", "git/**"],
  ["a/git", "a/git/**"],
  ["**/git", "**/git/**"],
  ["{a,b}/git", "{a,b}/git/**"],
  ["draft.md", "draft.md/**"],
  // An escaped character stands for itself, so the name stays plain.
  ["\\[old\\]", "\\[old\\]/**"],
])("reads %s, whose last segment is a plain name, as %s", (pattern, glob) => {
  expect(patternGlob(pattern)).toBe(glob);
});

it.each(["*", "*/", "git/*", "git/**", "**/_*/**", "*.md", "[!a]", "a?", "{a,b}", "a/!(b)", "a|b"])(
  "keeps %s, whose last segment holds glob syntax, as written",
  (pattern) => {
    expect(patternGlob(pattern)).toBe(pattern);
  },
);

it.each([
  ["", "include", "The pattern is empty. Remove it, or write a path relative to the folder."],
  [
    "/git",
    "exclude",
    'The pattern "/git" starts with "/". Write it relative to the folder, without the "/".',
  ],
  [
    "!git",
    "include",
    'The pattern "!git" starts with "!". Write it without the "!" in exclude: a pattern never negates.',
  ],
  [
    "!git/**",
    "exclude",
    'The pattern "!git/**" starts with "!". Write it without the "!" in include: a pattern never negates.',
  ],
  [
    "!(git)",
    "include",
    'The pattern "!(git)" starts with "!". Write it without the "!" in exclude: a pattern never negates.',
  ],
] as const)("refuses %j in %s and says what to write", (pattern, list, message) => {
  expect(refusal(pattern, list)).toBe(message);
});

it("refuses the same patterns behind a leading ./, which the matcher drops", () => {
  expect(refusal("./!git", "exclude")).toContain('starts with "!"');
  expect(refusal(".//git", "exclude")).toContain('starts with "/"');
});

it.each(["git", "git/", "**/git", "*", "[!a]*", "a/!(b)", "\\!git", "./git", ".hidden", "wow!"])(
  "takes %s",
  (pattern) => {
    expect(refusal(pattern, "include")).toBeUndefined();
  },
);
