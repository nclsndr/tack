import { ExtensionFailure } from "@tackup/definitions";
import { Effect, Predicate } from "effect";
import type { HistoryNotFoundError } from "../../features/execution/execution.ts";
import type { ExecutionError } from "../../services/execution-platform.ts";

/** Every failure of its own a script command can end with. */
type ScriptRunError = ExecutionError | HistoryNotFoundError;

const isScriptRunError = (error: unknown): error is ScriptRunError =>
  Predicate.isTagged(error, "ExecutionError") || Predicate.isTagged(error, "HistoryNotFoundError");

/** Words one script failure for the envelope: a run's stage and outcome are public. */
const scriptFailure = (error: ScriptRunError): ExtensionFailure =>
  error._tag === "ExecutionError"
    ? new ExtensionFailure({
        classification:
          // Coverage skip: only a clean run carries `success`, and a clean run raises no error.
          /* v8 ignore next -- @preserve */
          error.classification === "success" ? "internal" : error.classification,
        code: error.code,
        message: error.message,
        details: {
          stage: error.stage,
          ...(error.details === undefined ? {} : { outcome: error.details }),
        },
      })
    : new ExtensionFailure({
        classification: "domain",
        code: "history-not-found",
        message: "No retained run has this identifier.",
        details: { runId: error.runId },
      });

/** Ends a script run with an {@link ExtensionFailure} in place of each failure scripts own. */
export const withScriptFailures = <A, E, R>(
  run: Effect.Effect<A, E, R>,
): Effect.Effect<A, Exclude<E, ScriptRunError> | ExtensionFailure, R> =>
  run.pipe(
    Effect.mapError((error) =>
      isScriptRunError(error)
        ? scriptFailure(error)
        : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The guard above removed every script failure.
          (error as Exclude<E, ScriptRunError>),
    ),
  );
