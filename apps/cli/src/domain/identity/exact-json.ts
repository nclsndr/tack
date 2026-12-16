/**
 * Reads JSON without changing a number. `JSON.parse` rounds a number JavaScript cannot hold, such as
 * `9007199254740993`, so a file read and written back would lose the operator's value. Here such a
 * number stays a raw number, which `JSON.stringify` writes as the text it was read from.
 */
import type { Schema } from "effect";

/** A number kept as its JSON text: an object with no prototype that only `JSON.rawJSON` makes. */
type RawNumber = { readonly rawJSON: string };

declare global {
  /**
   * The parts of the ECMAScript proposal "JSON.parse source text access" that TypeScript does not
   * declare yet. A reviver gets the `source` of a number, string, boolean or null only.
   */
  // oxlint-disable-next-line typescript/consistent-type-definitions -- only an interface merges into the global one
  interface JSON {
    parse(
      text: string,
      reviver: (
        key: string,
        value: Schema.Json,
        context: { readonly source: string },
      ) => Schema.Json,
    ): Schema.Json;
    rawJSON(text: string): RawNumber;
    isRawJSON(value: unknown): value is RawNumber;
  }
}

/**
 * The value a decimal number's text writes, in one form for each value: `1.50`, `15e-1` and `1.5`
 * are all `15e-1`. A zero keeps its sign, which `JSON.stringify` drops.
 */
const decimalValueOf = (text: string) => {
  const [mantissa = "", exponent = "0"] = text.toLowerCase().split("e");
  const [whole = "", fraction = ""] = mantissa.split(".");
  const digits = `${whole}${fraction}`.replace(/^(-?)0+/u, "$1");
  const significant = digits.replace(/0+$/u, "");
  const power = Number(exponent) - fraction.length + digits.length - significant.length;
  return significant === "" || significant === "-" ? significant : `${significant}e${power}`;
};

/**
 * Parses a JSON text, keeping each number JavaScript would change as a raw number. Every other
 * number is a plain one, so `10.0` in a file still equals `10`. Throws as `JSON.parse` does.
 */
export const parseExactJson = (text: string): Schema.Json =>
  JSON.parse(text, (_key, value, { source }) =>
    typeof value === "number" && decimalValueOf(source) !== decimalValueOf(String(value))
      ? JSON.rawJSON(source)
      : value,
  );

/** Whether a parsed value is a number {@link parseExactJson} kept as its text: no object to read. */
export const isRawNumber = (value: unknown): value is RawNumber => JSON.isRawJSON(value);

/** Whether a number's text is `-0`, which JavaScript holds and only `JSON.stringify` writes as `0`. */
export const isNegativeZero = (text: string) => decimalValueOf(text) === "-";

/** A key as a step of a key path: `.timeout`, or `["a.b"]` for a key that would read as two. */
const pathStep = (key: string) => (/^[\w$-]+$/u.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`);

/**
 * The raw numbers of a value {@link parseExactJson} read, each with its key path, such as
 * `.hooks.Stop[0].hooks[0].timeout`.
 */
export const rawNumbersIn = (
  value: Schema.Json,
  path = "",
): ReadonlyArray<{ readonly path: string; readonly text: string }> => {
  if (isRawNumber(value)) return [{ path, text: value.rawJSON }];
  if (Array.isArray(value))
    return value.flatMap((each, index) => rawNumbersIn(each, `${path}[${index}]`));
  return typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, each]) => rawNumbersIn(each, `${path}${pathStep(key)}`))
    : [];
};
