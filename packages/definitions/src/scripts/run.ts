import { Schema } from "effect";
import type { Selector } from "../command/grammar.ts";
import { ScriptAddressSchema } from "./declaration.ts";

/** Limits shared by transport, execution, and local evidence. */
export const executionLimits = {
  inputBytes: 1024 * 1024,
  valueBytes: 1024 * 1024,
  eventBytes: 64 * 1024,
  logBytes: 10 * 1024 * 1024,
  logEvents: 10000,
  graceMs: 5000,
} as const;
const RunLogSchema = Schema.Struct({
  source: Schema.Literals(["stdout", "stderr", "script", "shell", "supervisor"]),
  sequence: Schema.Number,
  timestamp: Schema.String,
  content: Schema.String,
});
export type RunLog = typeof RunLogSchema.Type;
const RunStageSchema = Schema.Literals([
  "invocation",
  "resolution",
  "load",
  "preflight",
  "input",
  "construction",
  "execution",
  "output",
  "cleanup",
  "worker",
  "history",
]);
export const RunFailureSchema = Schema.Struct({
  stage: RunStageSchema,
  code: Schema.String,
  message: Schema.String,
  classification: Schema.Literals([
    "success",
    "domain",
    "invalid-invocation",
    "invalid-configuration",
    "persistence",
    "internal",
    "interruption",
  ]),
  details: Schema.optionalKey(Schema.Json),
});
export type RunFailure = typeof RunFailureSchema.Type;
type RunStage = RunFailure["stage"];
type RunClassification = RunFailure["classification"];
/**
 * Script, cleanup, timeout, and lock outcomes that are domain results rather than faults. A
 * script's own defect is the author's to fix, not Tack's, so it is one of them.
 */
const domainCodes: ReadonlySet<string> = new Set([
  "expected_failure",
  "executed_defect",
  "cleanup_failed",
  "boundary_too_large",
  "timeout",
  "state_busy",
]);
/** Stages whose failures come from operator configuration, sources, or declared boundaries. */
const configurationStages: ReadonlySet<RunStage> = new Set([
  "resolution",
  "load",
  "preflight",
  "input",
]);

/**
 * Classifies one run failure from its stage and code. This is the only classification rule for
 * operator runs: success and interruption first, then domain codes, persistence, invocation, and
 * configuration stages; everything else is internal.
 */
export const classifyRunFailure = (stage: RunStage, code: string): RunClassification => {
  if (code === "success") return "success";
  if (code === "interrupted") return "interruption";
  if (domainCodes.has(code)) return "domain";
  if (stage === "history" || code === "state_storage_failed") return "persistence";
  if (stage === "invocation") return "invalid-invocation";
  if (configurationStages.has(stage)) return "invalid-configuration";
  return "internal";
};

/** Builds a run failure whose classification is derived from its stage and code. */
export const runFailure = (
  stage: RunStage,
  code: string,
  message: string,
  details?: Schema.Json,
): RunFailure => ({
  stage,
  code,
  message,
  classification: classifyRunFailure(stage, code),
  ...(details === undefined ? {} : { details }),
});
export const RunResultSchema = Schema.Struct({
  runId: Schema.String,
  outcome: RunFailureSchema,
  core: Schema.optionalKey(Schema.Json),
  logs: Schema.Array(RunLogSchema),
  logTruncation: Schema.Struct({
    truncated: Schema.Boolean,
    observedBytes: Schema.Number,
    observedEvents: Schema.Number,
    reasons: Schema.Array(Schema.String),
  }),
  finalization: Schema.Literals(["complete", "incomplete", "not-started"]),
  termination: Schema.optionalKey(
    Schema.Struct({
      reason: Schema.Literals(["timeout", "user-interruption"]),
      forced: Schema.Boolean,
    }),
  ),
});
export type OperatorRunResult = typeof RunResultSchema.Type;

/** The `script run` result: one run's result, led by its `kind`. */
export const ScriptRunPayloadSchema = Schema.Struct({
  kind: Schema.Literal("script-run"),
  ...RunResultSchema.fields,
});

/** One exact operator run; input-source conflicts are recorded as attempts. */
export type OperatorRunRequest = {
  readonly address: typeof ScriptAddressSchema.Type;
  readonly selector: Selector;
  readonly cwd?: string;
  readonly targetConflict?: boolean;
  /** The run input: JSON text, or `-` to read it from standard input. */
  readonly input?: string;
  /** The command-line words after `--`: the script's arguments, read by the worker. */
  readonly words?: ReadonlyArray<string>;
  readonly timeoutMs?: number;
  readonly quiet?: boolean;
};
/** The target a run executed in, as its history record keeps it: a project root or the user. */
export const RunTargetSchema = Schema.Union([
  Schema.Struct({
    _tag: Schema.Literal("project-root"),
    canonicalPath: Schema.String,
    projectName: Schema.String,
  }),
  Schema.Struct({ _tag: Schema.Literal("user"), canonicalPath: Schema.String }),
]);
/** The target a run executed in, as its history record keeps it: a project root or the user. */
export type RunTarget = typeof RunTargetSchema.Type;
