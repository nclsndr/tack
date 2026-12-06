/**
 * The status the reader checks for saved changes: the revision served, the last failure, and what
 * the project root has checked out. This module loads only `effect` and the boot's Schemas, so both
 * the engine and the browser load it.
 */
import { Schema } from "effect";
import { ReaderCheckoutSchema } from "./boot.ts";

/** The answer of `/__tack/status`; the engine always sends every field. */
export const ReaderStatusSchema = Schema.Struct({
  revision: Schema.String,
  error: Schema.optional(Schema.String),
  checkout: Schema.optional(Schema.NullOr(ReaderCheckoutSchema)),
});

export type ReaderStatus = typeof ReaderStatusSchema.Type;
