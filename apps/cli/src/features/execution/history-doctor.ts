import { Effect } from "effect";
import { type NextCommand, plural, skippedCheck, type SlotDoctorCheck } from "@tackup/definitions";
import type { StateOptions } from "../../services/state-store.ts";
import { listScriptHistory } from "./execution.ts";

/**
 * The retained script runs: a record that cannot be read warns and names `tack script history`,
 * which lists it; a history that cannot be listed fails; without any record the check is skipped.
 */
export const scriptsCheck = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  next: NextCommand,
) {
  const listed = yield* listScriptHistory(stateOptions, { limit: 1 }).pipe(
    Effect.map((history) => ({ history })),
    Effect.catchTag("ExecutionError", (error) => Effect.succeed({ error })),
  );
  if ("error" in listed)
    return {
      id: "scripts",
      outcome: "failed",
      message: `The retained script runs could not be listed: ${listed.error.message}`,
      next: next(["tack", "script", "history"]),
    } satisfies SlotDoctorCheck<"scripts">;
  const { history } = listed;
  if (history.issues.length > 0)
    return {
      id: "scripts",
      outcome: "warning",
      message: `${plural(history.issues.length, "retained script run record")} could not be read.`,
      subjects: history.issues.map(({ path }) => path),
      next: next(["tack", "script", "history"]),
    } satisfies SlotDoctorCheck<"scripts">;
  return history.total === 0
    ? skippedCheck("scripts", "No script run is retained.")
    : ({
        id: "scripts",
        outcome: "ok",
        message: `${plural(history.total, "retained script run record")} can be read.`,
      } satisfies SlotDoctorCheck<"scripts">);
});
