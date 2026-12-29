/**
 * Pure replacements for the few Node built-ins that domain and feature modules used for plain
 * computation, so the command graph runs wherever Effect runs. Each one is tested against the Node
 * function it replaces. The checks for a plain JSON object, which one of them needs, sit beside them.
 */
import { Effect, Path, type Schema } from "effect";
import { isRawNumber } from "./exact-json.ts";

/**
 * POSIX path operations as plain functions: Effect's port of Node's `path.posix`, which is what
 * Node's `path` is on every platform Tack supports. `resolve` falls back to the process working
 * directory only for relative input.
 */
export const posixPath: Path.Path = Effect.runSync(
  Effect.gen(function* () {
    return yield* Path.Path;
  }).pipe(Effect.provide(Path.layer)),
);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Whether a value is a plain JSON object: no array, and no number kept as its text. */
export const isPlainObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  isRecord(value) && Array.isArray(value) === false && isRawNumber(value) === false;

/** A JSON object, as a plain record type that spreads as one. */
export type JsonRecord = { readonly [key: string]: Schema.Json };

/** A JSON value that is an object, as a record, or undefined for any other value. */
export const jsonRecordOf = (value: Schema.Json): JsonRecord | undefined =>
  isPlainObject(value) ? value : undefined;

/**
 * Node's `util.isDeepStrictEqual` for the plain data Tack compares (primitives, arrays and plain
 * objects): primitives by `Object.is`, containers by prototype, keys and items. Unlike Node's, it
 * holds -0 and 0 equal, as JSON text that Tack writes has one zero.
 */
export const deepStrictEqual = (left: unknown, right: unknown): boolean => {
  if (left === right || Object.is(left, right)) return true;
  if (isRecord(left) === false || isRecord(right) === false) return false;
  if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && deepStrictEqual(left[key], right[key]))
  );
};

/** Joins byte chunks into one array, as `Buffer.concat` does. */
export const concatBytes = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
  const joined = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
  chunks.reduce((offset, chunk) => {
    joined.set(chunk, offset);
    return offset + chunk.byteLength;
  }, 0);
  return joined;
};
