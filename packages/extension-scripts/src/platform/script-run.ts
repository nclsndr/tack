import { Cause, Effect, Exit, Logger, type Schema, Scope } from "effect";
import { errorReportLimits, executionLimits, type ScriptErrorReport } from "@tackup/definitions";
import { truncationLimits, type ScriptOutcome } from "./script-outcome.ts";

/** What a script reports through `fail`: its message and JSON details. */
type ExpectedFailure = { readonly message: string; readonly details: Schema.Json };
/** A script turned into one Effect program: its JSON result, its expected failure, its cleanup. */
export type ScriptProgram = Effect.Effect<Schema.Json, ExpectedFailure, Scope.Scope>;

/**
 * An error a script threw, already stripped of its secret values. Its message becomes the run's
 * message, so the author can read why the script stopped, and its report, when it has one, says
 * where.
 */
export class ScriptError extends Error {
  override readonly name = "ScriptError";
  readonly report: ScriptErrorReport | undefined;
  constructor(message: string, report?: ScriptErrorReport) {
    super(message);
    this.report = report;
  }
}

type Primary = ScriptOutcome["primary"];
type Failure = Extract<Primary, { readonly status: "failure" }>;
type Diagnostic = NonNullable<Failure["diagnostics"]>[number];

const bytes = (value: string) => Buffer.byteLength(value);

/** Bounded text for one cause reason, without the value of anything but text and errors. */
const describe = (value: unknown): string => {
  if (typeof value === "string") return value.slice(0, errorReportLimits.messageLength);
  if (value instanceof Error) return value.message.slice(0, errorReportLimits.messageLength);
  if (["number", "boolean", "undefined"].includes(typeof value) || value === null)
    return String(value);
  return "<runtime value>";
};
const diagnostics = (cause: Cause.Cause<unknown>): ReadonlyArray<Diagnostic> =>
  cause.reasons
    .slice(0, 100)
    .map((reason) =>
      Cause.isDieReason(reason)
        ? { kind: "Die", message: describe(reason.defect) }
        : Cause.isFailReason(reason)
          ? { kind: "Fail", message: describe(reason.error) }
          : { kind: "Interrupt", message: "Execution interrupted." },
    );
const failure = (
  stage: Failure["stage"],
  code: Failure["code"],
  message: string,
  cause?: Cause.Cause<unknown>,
): Failure => ({
  status: "failure",
  stage,
  code,
  message,
  ...(cause === undefined ? {} : { diagnostics: diagnostics(cause) }),
});
const tooLarge = (value: Schema.Json) => bytes(JSON.stringify(value)) > executionLimits.valueBytes;

/**
 * Classifies how a program ended. A defect wins over an interruption, and an interruption over the
 * expected failure; a result or failure over the value byte limit is refused.
 */
const classify = (exit: Exit.Exit<Schema.Json, ExpectedFailure>): Primary => {
  if (Exit.isSuccess(exit))
    return tooLarge(exit.value)
      ? failure("output", "boundary_too_large", "Encoded boundary exceeds its byte limit.")
      : { status: "success", stage: "output", code: "success", encoded: exit.value };
  const cause = exit.cause;
  const defect = cause.reasons.find((reason) => Cause.isDieReason(reason));
  if (defect !== undefined) {
    const thrown = defect.defect instanceof ScriptError ? defect.defect : undefined;
    return {
      ...failure(
        "execution",
        "executed_defect",
        thrown?.message ?? "Program execution defect.",
        cause,
      ),
      ...(thrown?.report === undefined ? {} : { error: thrown.report }),
    };
  }
  if (cause.reasons.some((reason) => Cause.isInterruptReason(reason)))
    return failure("execution", "interrupted", "Program execution interrupted.", cause);
  const failures = cause.reasons.filter(Cause.isFailReason).map((reason) => reason.error);
  const [first] = failures;
  // A failure without any reason says nothing the author meant, so it reads as a defect.
  if (first === undefined)
    return failure("execution", "executed_defect", "Program execution defect.", cause);
  if (tooLarge(failures))
    return failure(
      "execution",
      "boundary_too_large",
      "Encoded boundary exceeds its byte limit.",
      cause,
    );
  return {
    // The script's own message says what failed, as `fail(message)` reported it.
    ...failure(
      "execution",
      "expected_failure",
      first.message.slice(0, errorReportLimits.messageLength),
      cause,
    ),
    encoded: first,
    encodedFailures: failures,
  };
};

/**
 * A logger that passes each script log on as one line of text, within the run's log bounds: an
 * event is cut at its byte limit, and the events past the count or total byte limit are dropped.
 * It records each limit it applied, with the amount observed the last time it applied.
 */
const boundedLogger = (onLog: (content: string) => void) => {
  const truncation = new Map<keyof typeof truncationLimits, number>();
  let events = 0;
  let total = 0;
  const logger = Logger.make<unknown, void>(({ message }) => {
    const content = [message]
      .flat()
      .map((part: unknown) => (typeof part === "string" ? part : describe(part)))
      .join(" ");
    const length = bytes(content);
    events += 1;
    total += length;
    if (events > executionLimits.logEvents) truncation.set("event_count", events);
    else if (total > executionLimits.logBytes) truncation.set("total_bytes", total);
    else if (length <= executionLimits.eventBytes) onLog(content);
    else {
      truncation.set("event_bytes", length);
      onLog(
        Buffer.from(content)
          .subarray(0, executionLimits.eventBytes)
          .toString("utf8")
          .replace(/�$/, ""),
      );
    }
  });
  return {
    layer: Logger.layer([logger]),
    truncation: (): ScriptOutcome["truncation"] =>
      [...truncation].map(([reason, observed]) => ({
        reason,
        observed,
        limit: truncationLimits[reason],
      })),
  };
};

/**
 * Runs one script program in its own scope and reports its outcome once its cleanup settled. The
 * signal interrupts the program, and a program whose signal is already aborted never starts.
 * Cleanup runs after the program in every case; a cleanup failure keeps the primary result and
 * makes the run fail.
 */
export const runProgram = async (
  program: ScriptProgram,
  options: { readonly signal: AbortSignal; readonly onLog: (content: string) => void },
): Promise<ScriptOutcome> => {
  const logs = boundedLogger(options.onLog);
  if (options.signal.aborted === true)
    return {
      status: "failure",
      stage: "execution",
      code: "interrupted",
      primary: failure(
        "execution",
        "interrupted",
        "Program execution interrupted before construction.",
        Cause.interrupt(),
      ),
      finalization: { status: "not_started" },
      truncation: [],
    };
  const scope = Scope.makeUnsafe();
  const exit = await Effect.runPromiseExit(
    Effect.provide(Scope.provide(program, scope), logs.layer),
    { signal: options.signal },
  );
  const primary = classify(exit);
  const cleanup = await Effect.runPromiseExit(Effect.provide(Scope.close(scope, exit), logs.layer));
  return {
    ...(Exit.isSuccess(cleanup)
      ? { status: primary.status, stage: primary.stage, code: primary.code }
      : { status: "failure", stage: "cleanup", code: "cleanup_failed" }),
    primary,
    finalization: Exit.isSuccess(cleanup)
      ? { status: "complete" }
      : { status: "failed", diagnostics: diagnostics(cleanup.cause) },
    truncation: logs.truncation(),
  };
};
