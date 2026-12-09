import { Schema } from "effect";

/**
 * The bounds of an error report: how many frames, causes and aggregated errors it keeps, and the
 * length of its message, of a cause's message and of its source line. The message limit is the
 * one every script outcome message has.
 */
export const errorReportLimits = {
  frames: 10,
  causes: 5,
  errors: 10,
  messageLength: 4096,
  nestedMessageLength: 1024,
  sourceLength: 200,
} as const;

/** A place in a script's source: a file relative to its source folder, a line and a column. */
const ErrorLocationSchema = Schema.Struct({
  function: Schema.optionalKey(Schema.String),
  file: Schema.String,
  line: Schema.Int,
  column: Schema.optionalKey(Schema.Int),
});
export type ErrorLocation = typeof ErrorLocationSchema.Type;

/** A location as `scripts/lib/manifest.ts:10:20`, its column left out when unknown. */
export const locationText = (location: ErrorLocation): string =>
  `${location.file}:${location.line}${location.column === undefined ? "" : `:${location.column}`}`;

/** The fields every error in a report has: its name, message, code and where it was thrown. */
const errorFields = {
  name: Schema.String,
  message: Schema.String,
  code: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(ErrorLocationSchema),
  /** The source line at `location`, cut to {@link errorReportLimits}. */
  source: Schema.optionalKey(Schema.String),
};
/** An error that caused another, or one of an aggregate's errors: one level, without frames. */
const NestedErrorSchema = Schema.Struct(errorFields);
export type NestedError = typeof NestedErrorSchema.Type;

/**
 * What a run reports about an error a script threw, in its own source only: the message, where it
 * was thrown, that source line, the script's own call frames, the causes it wraps and an
 * aggregate's errors. Paths are relative to the source folder, and secret values are replaced.
 */
export const ScriptErrorReportSchema = Schema.Struct({
  ...errorFields,
  /** The script's own frames, innermost first, the first one being `location`. */
  frames: Schema.optionalKey(Schema.Array(ErrorLocationSchema)),
  /** How many more of the script's own frames the report left out. */
  omittedFrames: Schema.optionalKey(Schema.Int),
  /** `error.cause`, then its cause, outermost first. */
  causes: Schema.optionalKey(Schema.Array(NestedErrorSchema)),
  /** An `AggregateError`'s errors. */
  errors: Schema.optionalKey(Schema.Array(NestedErrorSchema)),
});
export type ScriptErrorReport = typeof ScriptErrorReportSchema.Type;
