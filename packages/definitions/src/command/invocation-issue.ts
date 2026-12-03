import { Schema } from "effect";

export const invocationErrorCodes = [
  "extension-disabled",
  "invalid-command",
  "invalid-flag",
  "invalid-selector",
  "missing-argument",
  "terminal-required",
] as const;

/** Reports a transport rule broken while a recognized command builds its invocation. */
export class InvocationIssue extends Schema.TaggedError<InvocationIssue>()("InvocationIssue", {
  code: Schema.Literals(invocationErrorCodes),
  message: Schema.String,
}) {}
