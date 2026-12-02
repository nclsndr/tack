import { Effect } from "effect";
import {
  cleanManagedLinks,
  resetTack,
  retrySelectedPendingRemovals,
} from "../../features/removal/selected-removal.ts";
import type { RemovalExecution } from "../../features/removal/removal.ts";
import { initializeState } from "../../services/state-store.ts";
import { removalOutcome, withOutsidePendingDiagnostic } from "../envelope/outcomes.ts";
import { stateClean, stateInit, stateReset } from "../commands/state.ts";
import { stateInitView } from "../human/mutation-views.ts";
import { stateCleanView, stateResetView } from "../human/removal-views.ts";
import { cwdOrCurrent, implement, onlyUserOrAllSelector } from "./route.ts";

const cleanupOutcome = (execution: RemovalExecution) =>
  removalOutcome(execution, {
    planned: [execution.plan],
    applied: execution.applied === undefined ? undefined : [execution.applied],
  });

/** State initialization, selected cleanup or its pending-only retry, and the full reset. */
export const stateCommands = [
  implement(stateInit, {
    view: stateInitView,
    run: (_, { stateOptions, outcome }) =>
      initializeState(stateOptions).pipe(Effect.map((applied) => outcome.applied(applied))),
  }),
  implement(stateClean, {
    needsHome: onlyUserOrAllSelector,
    view: stateCleanView,
    run: (invocation, { stateOptions }) =>
      Effect.gen(function* () {
        const cwd = yield* cwdOrCurrent(invocation.cwd);
        const request = { apply: invocation.apply, cwd, selector: invocation.selector };
        if (invocation.pending === false)
          return cleanupOutcome(yield* cleanManagedLinks(stateOptions, request));
        const execution = yield* retrySelectedPendingRemovals(stateOptions, request);
        // The retry reports pending removals outside its selection from the document it planned on.
        return withOutsidePendingDiagnostic(
          cleanupOutcome(execution),
          execution.state,
          execution.plan.selection,
        );
      }),
  }),
  implement(stateReset, {
    view: stateResetView,
    run: (invocation, { stateOptions }) =>
      resetTack(stateOptions, { apply: invocation.apply }).pipe(Effect.map(cleanupOutcome)),
  }),
] as const;
