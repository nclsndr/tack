import { Schema } from "effect";

/**
 * How every glob of Tack is compiled: a name that starts with a dot matches like any other, and
 * `[!a]` is any character but `a`, as `[^a]` is. This package loads no matcher, so each workspace
 * hands these to its own.
 */
export const globOptions = { dot: true, posix: true } as const;

/** A name with no glob syntax; an escaped character stands for itself. */
const plainName = /^(?:[^*?[\]{}()|\\]|\\[\s\S])+$/;

/**
 * The glob an `include` or `exclude` pattern stands for. A pattern whose last segment is a plain
 * name covers that path and everything below it, with or without a trailing `/`; any other pattern
 * is the glob it spells.
 */
export const patternGlob = (pattern: string): string => {
  const path = pattern.replace(/\/+$/, "");
  return plainName.test(path.slice(path.lastIndexOf("/") + 1)) === true ? `${path}/**` : pattern;
};

/**
 * How no pattern may start: with `!` or `/`, also behind a leading `./`, which a matcher drops.
 * `!(name)` at the start is refused as `!name` is.
 */
const refusedStart = /(?:\.\/)?([!/])/u.source;

/** Checks one pattern of the `include` or `exclude` list; a refusal says what to write instead. */
export const patternCheck = (list: "include" | "exclude") =>
  Schema.makeFilter(
    (pattern: string) => {
      if (pattern === "")
        return "The pattern is empty. Remove it, or write a path relative to the folder.";
      const start = new RegExp(`^${refusedStart}`, "u").exec(pattern)?.[1];
      if (start === undefined) return undefined;
      return start === "!"
        ? `The pattern ${JSON.stringify(pattern)} starts with "!". Write it without the "!" in ${list === "include" ? "exclude" : "include"}: a pattern never negates.`
        : `The pattern ${JSON.stringify(pattern)} starts with "/". Write it relative to the folder, without the "/".`;
    },
    { toJsonSchema: () => ({ pattern: String.raw`^(?!${refusedStart})[\s\S]` }) },
  );
