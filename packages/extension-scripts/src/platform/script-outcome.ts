import { Schema } from "effect";
import { errorReportLimits, executionLimits, ScriptErrorReportSchema } from "@tackup/definitions";

const byteLength = (value: string) => Buffer.byteLength(value);
/** JSON data within the value byte limit: a script's result or its expected failure. */
const BoundedJson = Schema.Json.check(
  Schema.makeFilter((value) => byteLength(JSON.stringify(value)) <= executionLimits.valueBytes),
);
const Message = Schema.String.check(Schema.isMaxLength(errorReportLimits.messageLength));
const Diagnostics = Schema.Array(
  Schema.Struct({ kind: Schema.Literals(["Fail", "Die", "Interrupt"]), message: Message }),
).check(Schema.isMaxLength(200));
const Stage = Schema.Literals(["execution", "output", "cleanup"]);
const FailureCode = Schema.Literals([
  "expected_failure",
  "executed_defect",
  "interrupted",
  "boundary_too_large",
]);
/** The stages where each primary failure can happen. */
const failureStages: Readonly<Record<typeof FailureCode.Type, ReadonlyArray<typeof Stage.Type>>> = {
  expected_failure: ["execution"],
  executed_defect: ["execution"],
  interrupted: ["execution"],
  boundary_too_large: ["execution", "output"],
};
const PrimaryFailure = Schema.Struct({
  status: Schema.Literal("failure"),
  stage: Stage,
  code: FailureCode,
  message: Message,
  diagnostics: Schema.optionalKey(Diagnostics),
  /** Where a script's defect was thrown, when the script threw it. */
  error: Schema.optionalKey(ScriptErrorReportSchema),
  encoded: Schema.optionalKey(BoundedJson),
  encodedFailures: Schema.optionalKey(Schema.Array(BoundedJson)),
}).check(
  Schema.makeFilter((failure) => {
    if (failureStages[failure.code].includes(failure.stage) === false)
      return "Failure code does not belong to its stage.";
    if (
      failure.code === "expected_failure" &&
      (Object.hasOwn(failure, "encoded") === false || (failure.encodedFailures ?? []).length === 0)
    )
      return "Expected failure requires its encoded values.";
    return true;
  }),
);
const Primary = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("success"),
    stage: Schema.Literal("output"),
    code: Schema.Literal("success"),
    encoded: BoundedJson,
  }),
  PrimaryFailure,
]);
const Finalization = Schema.Union([
  Schema.Struct({ status: Schema.Literals(["not_started", "complete"]) }),
  Schema.Struct({ status: Schema.Literal("failed"), diagnostics: Diagnostics }),
]);
const TruncationReason = Schema.Literals(["event_bytes", "total_bytes", "event_count"]);
/** The limit each log truncation reason names. */
export const truncationLimits: Readonly<Record<typeof TruncationReason.Type, number>> = {
  event_bytes: executionLimits.eventBytes,
  total_bytes: executionLimits.logBytes,
  event_count: executionLimits.logEvents,
};
const Truncation = Schema.Struct({
  reason: TruncationReason,
  observed: Schema.Natural,
  limit: Schema.Natural,
}).check(
  Schema.makeFilter(
    (entry) => entry.limit === truncationLimits[entry.reason] && entry.observed > entry.limit,
  ),
);

/**
 * The outcome of one script program, as the worker reports it to the supervisor: the primary
 * result, the cleanup that followed it and how the script's logs were cut. The terminal status,
 * stage and code repeat the primary outcome, unless cleanup failed.
 */
export const ScriptOutcomeSchema = Schema.Struct({
  status: Schema.Literals(["success", "failure"]),
  stage: Stage,
  code: Schema.Union([Schema.Literals(["success", "cleanup_failed"]), FailureCode]),
  primary: Primary,
  finalization: Finalization,
  truncation: Schema.Array(Truncation).check(Schema.isMaxLength(3)),
}).check(
  Schema.makeFilter((outcome) => {
    if (outcome.finalization.status === "failed") {
      if (
        outcome.status !== "failure" ||
        outcome.stage !== "cleanup" ||
        outcome.code !== "cleanup_failed"
      )
        return "Failed finalization requires an outer cleanup failure.";
    } else if (
      outcome.status !== outcome.primary.status ||
      outcome.stage !== outcome.primary.stage ||
      outcome.code !== outcome.primary.code
    )
      return "Terminal status, stage and code must match the primary outcome.";
    if (outcome.finalization.status === "not_started" && outcome.primary.code !== "interrupted")
      return "Only a run interrupted before its program started skips cleanup.";
    if (new Set(outcome.truncation.map((entry) => entry.reason)).size !== outcome.truncation.length)
      return "Log truncation reasons must be unique.";
    return true;
  }),
);
/** One script program's outcome; see {@link ScriptOutcomeSchema}. */
export type ScriptOutcome = typeof ScriptOutcomeSchema.Type;
