/**
 * The text codecs Tack used to take from Bun's globals, backed by shipped packages so the CLI runs
 * the same under Node and under Bun.
 */
import picomatch from "picomatch";
import { globOptions, patternGlob } from "@tackup/definitions";
import { Result } from "effect";
import {
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
  stringify,
  visit,
  type Range,
  type Scalar,
} from "yaml";

/**
 * A mapping of a YAML document names one key twice; a mapping takes each key once. The docs
 * reader refuses the same documents with the same sentence: `yaml-parsers-agree.unit.test.ts`
 * holds the two parsers to one verdict.
 */
export class RepeatedYamlKeyError extends Error {
  override name = "RepeatedYamlKeyError";
  /** The repeated key, as the document spells its value. */
  readonly key: string;
  /** The 1-based lines of its first and second occurrence in the file. */
  readonly lines: readonly [number, number];
  /**
   * @param list - Whether either occurrence holds a list, which the two merge into rather than
   *   one replacing the other.
   */
  constructor(key: string, lines: readonly [number, number], list: boolean) {
    super(
      `The key "${key}" appears twice, at lines ${lines[0]} and ${lines[1]}. ${list ? "Merge them into one list." : "Keep one of them."}`,
    );
    this.key = key;
    this.lines = lines;
  }
}

/**
 * Why a text is not one YAML document: the parser's own error, a key a mapping repeats
 * ({@link RepeatedYamlKeyError}), or the error the parser raises while building the value, such as
 * the `ReferenceError` of an alias whose anchor the document never sets.
 */
export type YamlFailure = Error;

/** A scalar key with the range the parser gives it, which locates it in the text. */
type LocatedKey = Scalar & { readonly range: Range };

/** Whether a mapping key is a scalar the parser located; a key that is no scalar names no key. */
const isLocatedKey = (key: unknown): key is LocatedKey =>
  isScalar(key) && key.range !== null && key.range !== undefined;

/**
 * Parses one document: malformed YAML or several documents fail with the parser's error, and a
 * mapping that names a key twice fails with {@link RepeatedYamlKeyError} for the first one, its
 * lines counted from `firstLine`.
 */
const parseYaml = (text: string, firstLine = 1): Result.Result<unknown, YamlFailure> => {
  const lineCounter = new LineCounter();
  const document = parseDocument(text, { lineCounter, uniqueKeys: false });
  const [error] = document.errors;
  if (error !== undefined) return Result.fail(error);
  const lineOf = (key: LocatedKey) => lineCounter.linePos(key.range[0]).line + firstLine - 1;
  let repeated: RepeatedYamlKeyError | undefined;
  visit(document, {
    Map(_, map) {
      const seen = new Map<unknown, { readonly key: LocatedKey; readonly value: unknown }>();
      for (const { key, value } of map.items) {
        if (isLocatedKey(key) === false) continue;
        const first = seen.get(key.value);
        if (first !== undefined) {
          repeated = new RepeatedYamlKeyError(
            String(key.value),
            [lineOf(first.key), lineOf(key)],
            isSeq(first.value) || isSeq(value),
          );
          return visit.BREAK;
        }
        seen.set(key.value, { key, value });
      }
      return undefined;
    },
  });
  if (repeated !== undefined) return Result.fail(repeated);
  return Result.try({
    try: (): unknown => document.toJS(),
    // Coverage skip: the parser raises only Error instances while it builds a value.
    /* v8 ignore next -- @preserve */
    catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
  });
};

/** Reads and writes YAML documents. */
export const Yaml = {
  /**
   * Parses one document as the docs reader does: a key repeated in one mapping is refused with
   * both of its lines, counted from `firstLine`, the file line the text starts at.
   */
  read: (text: string, firstLine?: number): Result.Result<unknown, YamlFailure> =>
    parseYaml(text, firstLine),
  /** Why a text did not parse: a repeated key's own sentence, or the parser's error. */
  failure: (failure: YamlFailure): string =>
    failure instanceof RepeatedYamlKeyError ? failure.message : String(failure),
  /** Writes block YAML with two-space indentation and a final newline. */
  stringify: (value: unknown): string => stringify(value, { indent: 2 }),
};

/** The pattern that names one `/`-separated relative path, whatever glob syntax its names hold. */
export const literalPattern = (path: string): string =>
  path.replaceAll(/[*?[\]{}()|\\"]|^!/g, String.raw`\$&`);

/** One `include` or `exclude` pattern, read as {@link patternGlob} reads it. */
export class Glob {
  readonly #matches: (path: string) => boolean;
  constructor(pattern: string) {
    this.#matches = picomatch(patternGlob(pattern), globOptions);
  }
  /** Whether a slash-separated relative path matches the pattern. */
  match(path: string): boolean {
    return this.#matches(path);
  }
}
