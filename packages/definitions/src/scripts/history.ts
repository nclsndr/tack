import { Schema } from "effect";
import { ScriptAddressSchema } from "./declaration.ts";
import { RunFailureSchema, RunResultSchema } from "./run.ts";

export const HistoryRecordSchema = Schema.Struct({
  version: Schema.Literal(1),
  runId: Schema.String,
  status: Schema.Literals(["pending", "complete"]),
  startedAt: Schema.String,
  finishedAt: Schema.optionalKey(Schema.String),
  address: ScriptAddressSchema,
  originalInput: Schema.optionalKey(Schema.Json),
  /** The command-line words after `--` the run was given, in place of JSON input. */
  originalWords: Schema.optionalKey(Schema.Array(Schema.String)),
  target: Schema.optionalKey(Schema.Json),
  result: Schema.optionalKey(RunResultSchema),
  diagnostics: Schema.optionalKey(Schema.Json),
}).check(
  Schema.makeFilter((record) =>
    record.status === "pending"
      ? record.result === undefined && record.finishedAt === undefined
        ? []
        : ["Pending history cannot contain terminal fields."]
      : record.result !== undefined &&
          record.finishedAt !== undefined &&
          record.result.runId === record.runId
        ? []
        : ["Completed history requires its matching terminal result and finish time."],
  ),
);
export type HistoryRecord = typeof HistoryRecordSchema.Type;

/** Storage-safe run identifier grammar: 36 lowercase hexadecimal digits or hyphens, no folding. */
export const isHistoryRunId = (runId: string) => /^[a-f0-9-]{36}$/.test(runId);
/** Bounds for one `history list` page. */
export const historyListBounds = { defaultLimit: 20, maximumLimit: 100 } as const;
/** A compact projection of one retained run; `history show` keeps the full record. */
const HistorySummarySchema = Schema.Struct({
  runId: Schema.String,
  status: HistoryRecordSchema.fields.status,
  address: ScriptAddressSchema,
  startedAt: Schema.String,
  finishedAt: Schema.optionalKey(Schema.String),
  outcome: Schema.optionalKey(
    Schema.Struct({
      code: RunFailureSchema.fields.code,
      classification: RunFailureSchema.fields.classification,
    }),
  ),
});
export type HistorySummary = typeof HistorySummarySchema.Type;
/** A retained record file that listing skipped, named by path without its raw content. */
const HistoryIssueSchema = Schema.Struct({
  path: Schema.String,
  reason: Schema.Literals(["unreadable", "invalid", "invalid-name", "run-id-mismatch"]),
});
export type HistoryIssue = typeof HistoryIssueSchema.Type;
/** The `script history` payload: one page of readable runs, newest first; `total` counts every readable retained record. */
export const HistoryListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("run-history"),
  runs: Schema.Array(HistorySummarySchema),
  total: Schema.Number,
  offset: Schema.Number,
  limit: Schema.Number,
  truncated: Schema.Boolean,
  issues: Schema.Array(HistoryIssueSchema),
});
/** One page of retained runs, as `script history` lists it. */
export type HistoryList = Omit<typeof HistoryListPayloadSchema.Type, "kind">;

/** Projects the listing fields of one validated record without input, logs, or diagnostics. */
export const summarizeHistory = (record: HistoryRecord): HistorySummary => ({
  runId: record.runId,
  status: record.status,
  address: record.address,
  startedAt: record.startedAt,
  ...(record.finishedAt === undefined ? {} : { finishedAt: record.finishedAt }),
  ...(record.result === undefined
    ? {}
    : {
        outcome: {
          code: record.result.outcome.code,
          classification: record.result.outcome.classification,
        },
      }),
});

/** The `script history clear` preview: how many run records a clear would remove. */
export const HistoryClearPlanSchema = Schema.Struct({
  kind: Schema.Literal("history-clear-plan"),
  count: Schema.Number,
});

/** The `script history clear` application: how many run records it removed. */
export const HistoryClearApplicationSchema = Schema.Struct({
  kind: Schema.Literal("history-clear-application"),
  removedCount: Schema.Number,
});
