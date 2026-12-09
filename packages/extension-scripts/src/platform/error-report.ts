import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import {
  errorReportLimits,
  type ErrorLocation,
  type NestedError,
  type ScriptErrorReport,
} from "@tackup/definitions";
import { sourceColumn } from "./script-api-loader.ts";
import { pathInside, pathOfPlace } from "./source-path.ts";

/** What a report is built against: the script's source folder and the secret scrubber. */
export type ReportContext = {
  /** The absolute source folder: only frames under it, outside `node_modules`, are the script's. */
  readonly sourcePath: string;
  /** Replaces the declared secret values in a text. */
  readonly scrub: (text: string) => string;
};

/**
 * One V8 or Bun stack frame: `at name (place:line:column)` or `at place:line:column`, either one
 * after `async ` when the frame awaits.
 */
const framePattern = /^\s*at (?:async )?(?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/;

/** The script's own frames in a stack, innermost first, with paths relative to its source. */
const ownFrames = (
  error: Error,
  { sourcePath, scrub }: ReportContext,
): ReadonlyArray<ErrorLocation> =>
  (error.stack ?? "").split("\n").flatMap((line) => {
    const match = framePattern.exec(line);
    if (match === null) return [];
    const [, name, place = "", row = "", column = ""] = match;
    const path = pathOfPlace(place);
    const file = isAbsolute(path) === true ? pathInside(sourcePath, path) : undefined;
    if (file === undefined || file.split("/").includes("node_modules") === true) return [];
    // An anonymous function, such as `<anonymous>` or `Object.<anonymous>`, has no name to show.
    const named = name === undefined || name.endsWith("<anonymous>") === true ? undefined : name;
    return [
      {
        ...(named === undefined ? {} : { function: scrub(named) }),
        file: scrub(file),
        line: Number(row),
        // On Node a frame counts columns in the compiled JavaScript; the author reads TypeScript.
        column: sourceColumn(path, Number(row), Number(column)),
      },
    ];
  });

/** A source line as a report keeps it: scrubbed, then cut, so a cut never leaves part of a secret. */
export const sourceText = (line: string, scrub: ReportContext["scrub"]): string =>
  scrub(line.trimEnd()).slice(0, errorReportLimits.sourceLength);

/** The line of a source file at a location, as a report keeps it; undefined when it cannot be read. */
export const sourceLine = (location: ErrorLocation, { sourcePath, scrub }: ReportContext) => {
  try {
    const line = readFileSync(join(sourcePath, location.file), "utf8").split("\n")[
      location.line - 1
    ];
    return line === undefined ? undefined : sourceText(line, scrub);
  } catch {
    return undefined;
  }
};

/** A text property of a thrown value, which can be anything, when it has that property as text. */
export const textProperty = (value: unknown, key: string): string | undefined => {
  const property: unknown =
    typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
  return typeof property === "string" ? property : undefined;
};

/** A code an error names, kept only when it is a short constant such as `ECONNREFUSED`. */
const codeOf = (error: Error) => {
  const code = textProperty(error, "code");
  return code !== undefined && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : undefined;
};

/**
 * What a value that is not an `Error` says: a primitive itself, and only the type and top-level
 * keys of an object, since its values can carry credentials no secret declares. A string is
 * scrubbed before it is quoted, as quoting escapes the characters a secret may hold.
 */
const valueText = (value: unknown, scrub: ReportContext["scrub"]) =>
  Array.isArray(value) === true
    ? `an array of ${value.length} items`
    : typeof value === "object" && value !== null
      ? Object.keys(value).length === 0
        ? "an object with no keys"
        : `an object with keys ${Object.keys(value).slice(0, 10).join(", ")}`
      : typeof value === "string"
        ? JSON.stringify(scrub(value))
        : String(value);

/** The message of a thrown value that is no `Error`, cut so the advice at its end always fits. */
const notAnErrorMessage = (text: string) => {
  const advice = ", not an Error. Throw an Error, or call fail(message, details) to return data.";
  const opening = "The script threw ";
  return `${opening}${text.slice(0, errorReportLimits.messageLength - opening.length - advice.length)}${advice}`;
};

/**
 * One error's name, message, code, and where it was thrown with that source line, beside the
 * script's own frames it was thrown through.
 */
const describeOne = (
  error: unknown,
  context: ReportContext,
  messageLength: number,
): { readonly described: NestedError; readonly frames: ReadonlyArray<ErrorLocation> } => {
  if (error instanceof Error === false)
    return {
      described: {
        name: typeof error,
        message: context.scrub(valueText(error, context.scrub)).slice(0, messageLength),
      },
      frames: [],
    };
  const frames = ownFrames(error, context);
  const [location] = frames;
  const code = codeOf(error);
  const source = location === undefined ? undefined : sourceLine(location, context);
  return {
    described: {
      name: context.scrub(error.name),
      message: context.scrub(error.message).slice(0, messageLength),
      ...(code === undefined ? {} : { code }),
      ...(location === undefined ? {} : { location }),
      ...(source === undefined ? {} : { source }),
    },
    frames,
  };
};

/** An error's causes, outermost first, up to the limit and without repeating one. */
const causesOf = (error: unknown): ReadonlyArray<unknown> => {
  const causes: unknown[] = [];
  let current: unknown = error instanceof Error ? error.cause : undefined;
  while (
    current !== undefined &&
    causes.length < errorReportLimits.causes &&
    causes.includes(current) === false &&
    current !== error
  ) {
    causes.push(current);
    current = current instanceof Error ? current.cause : undefined;
  }
  return causes;
};

/**
 * Describes what a script threw, from its own source only: the message, where it was thrown, that
 * source line, the script's own call frames, the causes it wraps and an aggregate's errors. Every
 * text has the declared secrets replaced; a value that is no `Error` reports its type and keys only.
 */
export const describeError = (error: unknown, context: ReportContext): ScriptErrorReport => {
  const { described, frames } = describeOne(error, context, errorReportLimits.messageLength);
  const nested = (value: unknown) =>
    describeOne(value, context, errorReportLimits.nestedMessageLength).described;
  const causes = causesOf(error).map(nested);
  const aggregated: ReadonlyArray<unknown> = error instanceof AggregateError ? error.errors : [];
  const errors = aggregated.slice(0, errorReportLimits.errors).map(nested);
  return {
    ...described,
    // A thrown value that is no `Error` gets a message that says so and what to do instead.
    ...(error instanceof Error ? {} : { message: notAnErrorMessage(described.message) }),
    ...(frames.length === 0 ? {} : { frames: frames.slice(0, errorReportLimits.frames) }),
    ...(frames.length > errorReportLimits.frames
      ? { omittedFrames: frames.length - errorReportLimits.frames }
      : {}),
    ...(causes.length === 0 ? {} : { causes }),
    ...(errors.length === 0 ? {} : { errors }),
  };
};
