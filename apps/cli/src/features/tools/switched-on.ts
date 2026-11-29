import { Effect } from "effect";
import { enabledToolsOf, type ToolId } from "../../domain/tools/tools.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";

/**
 * The tools the state at `stateOptions` switches on. A state that is missing, unreadable or of
 * another format switches none on, so help and completion still answer.
 */
export const switchedOnTools = (stateOptions: StateOptions) =>
  readInvocationSnapshot(stateOptions).pipe(
    Effect.map(({ state }) => enabledToolsOf(state.data)),
    Effect.orElseSucceed((): ReadonlyArray<ToolId> => []),
  );
