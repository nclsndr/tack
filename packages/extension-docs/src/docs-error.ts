import type { SourceResource } from "@tackup/definitions";
import { Schema } from "effect";

/** Reports actionable docs selection, configuration, and mount failures. */
export class DocsError extends Schema.TaggedError<DocsError>()("DocsError", {
  code: Schema.String,
  message: Schema.String,
  /** Safe public facts that let an operator repair the input, such as ambiguous candidates. */
  details: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  /** The commands the message names as the fix, as data the envelope's `next` is filled from. */
  next: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
}) {}

/** Whether two docs references name one resource of one source. */
export const sameDocsResource = (left: SourceResource, right: SourceResource) =>
  left.sourceRegistrationId === right.sourceRegistrationId && left.name === right.name;
