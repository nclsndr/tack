import { describe, expect, it } from "vitest";
import { Result } from "effect";
import { Glob, literalPattern, Yaml } from "./runtime-neutral.ts";

/** Why a text did not parse, in the words a diagnostic shows; `undefined` when it parsed. */
const refusalOf = (text: string, firstLine?: number) =>
  Result.match(Yaml.read(text, firstLine), {
    onFailure: Yaml.failure,
    onSuccess: () => undefined,
  });

describe("runtime-neutral YAML", () => {
  it("parses a mapping and refuses a repeated key, naming it and both of its lines", () => {
    expect(Yaml.read("name: first\nlist: [1, 2]\n")).toEqual(
      Result.succeed({ name: "first", list: [1, 2] }),
    );
    expect(refusalOf("name: first\nname: last\n")).toBe(
      'The key "name" appears twice, at lines 1 and 2. Keep one of them.',
    );
  });

  it("counts a repeated key's lines from the line the text starts at", () => {
    expect(refusalOf("name: first\nname: last\n", 5)).toBe(
      'The key "name" appears twice, at lines 5 and 6. Keep one of them.',
    );
  });

  it("asks to merge a repeated key whose value is a list", () => {
    expect(refusalOf("skills:\n  - path: a\nskills:\n  - path: b\n")).toBe(
      'The key "skills" appears twice, at lines 1 and 3. Merge them into one list.',
    );
  });

  it("passes over a key that is no scalar, which names no key to repeat", () => {
    expect(Yaml.read("? [a, b]\n: 1\nname: x\n")).toEqual(
      Result.succeed({ "[ a, b ]": 1, name: "x" }),
    );
  });

  it.each([
    ["malformed YAML", "key: [unclosed\n"],
    ["two documents", "version: 1\n---\nversion: 1\n"],
  ])("refuses %s with the parser's error, named by its class", (_case, text) => {
    expect(refusalOf(text)).toMatch(/^YAMLParseError: /);
  });

  it("refuses an alias whose anchor the document never sets", () => {
    expect(refusalOf("origin: *missing\n")).toBe(
      "ReferenceError: Unresolved alias (the anchor must be set before the alias): missing",
    );
  });

  it("writes block YAML with two-space indentation that parses back to the same value", () => {
    const value = { version: 1, skills: [{ path: "skills", include: ["*"] }], empty: [] };
    const text = Yaml.stringify(value);

    expect(text).toBe(
      'version: 1\nskills:\n  - path: skills\n    include:\n      - "*"\nempty: []\n',
    );
    expect(Yaml.read(text)).toEqual(Result.succeed(value));
  });
});

describe("runtime-neutral glob", () => {
  it.each([
    ["*.md", "guide.md", true],
    ["*.md", "nested/guide.md", false],
    ["**/*.md", "nested/guide.md", true],
    ["**/*.md", ".hidden/guide.md", true],
    [".*", ".env", true],
    ["drafts/", "drafts/", true],
    ["drafts/**", "drafts/one/two.md", true],
    ["{a,b}.ts", "b.ts", true],
    ["{a,b}.ts", "c.ts", false],
    // A plain last name covers the path, the folder and everything below it.
    ["git", "git", true],
    ["git", "git/", true],
    ["git", "git/.x/commit", true],
    ["git", "legit", false],
    ["git", "nested/git", false],
    ["git/", "git", true],
    ["git/", "git/commit", true],
    ["**/git", "git/commit", true],
    ["**/git", "nested/git/commit", true],
    // A wildcard in the last segment keeps its reach.
    ["*", "git", true],
    ["*", "git/commit", false],
    ["git/*", "git/deep/commit", false],
    ["git/**", "git", true],
    ["[!a]*", "apple", false],
    ["[!a]*", "bear", true],
    ["[^a]*", "apple", false],
    ["[^a]*", "bear", true],
  ])("matches %s against %s as %s", (pattern, path, expected) => {
    expect(new Glob(pattern).match(path)).toBe(expected);
  });

  it.each(["!old", "[old]", "a*b", "a?b", "{a,b}", "+(a)", "a|b", 'say "hi"', "back\\slash"])(
    "spells %s as a plain name, which covers it and all below it and nothing else",
    (name) => {
      const pattern = literalPattern(name);
      expect(pattern).not.toMatch(/^!/);
      const glob = new Glob(pattern);
      expect([name, `${name}/inner`, "a", "o", "a/inner"].map((path) => glob.match(path))).toEqual([
        true,
        true,
        false,
        false,
        false,
      ]);
    },
  );
});
