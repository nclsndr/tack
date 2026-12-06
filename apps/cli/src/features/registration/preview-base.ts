import { Effect } from "effect";
import { emptyState, type State } from "../../domain/state/state-schema.ts";
import {
  resolveStateDirectory,
  stateAutoInitializes,
  type StateOptions,
} from "../../services/state-store.ts";
import { makeCommandSnapshot, readInvocationSnapshot } from "../snapshot/command-snapshot.ts";

/** The state an `--apply` initializes: the default state directory and the adapters it enables. */
export type PlannedInitialization = {
  readonly stateDirectory: string;
  readonly enabledAdapters: ReadonlyArray<string>;
};

/** The state a preview's `--apply` would initialize, as plain registration does. */
const plannedInitialization = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const stateDirectory = yield* resolveStateDirectory(stateOptions);
  const enabledAdapters =
    stateOptions.initialAdapters === undefined ? [] : [...(yield* stateOptions.initialAdapters)];
  return { stateDirectory, enabledAdapters } satisfies PlannedInitialization;
});

/**
 * What a preview reads: the snapshot of the state, or, with no state yet, of the empty state its
 * `--apply` initializes with the adapters it would enable. `initialization` is that state, absent when
 * the state exists or would not be initialized.
 */
export const previewBase = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const current = yield* readInvocationSnapshot(stateOptions).pipe(
    Effect.map((snapshot) => ({ snapshot, stateExists: true })),
    Effect.catchTag("StateNotInitializedError", () =>
      Effect.succeed({ snapshot: undefined, stateExists: false }),
    ),
  );
  if (current.snapshot !== undefined)
    return { snapshot: current.snapshot, initialization: undefined, stateExists: true };
  const initializes = stateAutoInitializes(stateOptions);
  const initialization = initializes ? yield* plannedInitialization(stateOptions) : undefined;
  const enabledAdapters =
    initializes && stateOptions.initialAdapters !== undefined
      ? [...(yield* stateOptions.initialAdapters)]
      : [];
  const state = emptyState();
  const snapshot = yield* makeCommandSnapshot({
    ...state,
    data: { ...state.data, enabledAdapters },
  } satisfies State);
  return { snapshot, initialization, stateExists: false };
});
