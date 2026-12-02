import { Schema } from "effect";

/** How a failed run is classified in the public envelope; success and partial are not failures. */
export const failureClassifications = [
  "domain",
  "invalid-invocation",
  "invalid-configuration",
  "persistence",
  "internal",
  "interruption",
] as const;

/**
 * The one typed failure an extension's run ends with. The extension words it: the core shows its
 * classification, code, message, JSON details and the commands the message names as the fix,
 * without knowing the extension's own errors.
 */
export class ExtensionFailure extends Schema.TaggedError<ExtensionFailure>()("ExtensionFailure", {
  classification: Schema.Literals(failureClassifications),
  code: Schema.String,
  message: Schema.String,
  /** Public facts that let an operator repair the input, shown as the diagnostic's details. */
  details: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
  /** The commands the message names as the fix, each as argv starting with `tack`. */
  next: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
}) {}
