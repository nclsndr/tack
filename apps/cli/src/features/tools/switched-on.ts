import { Effect } from "effect";
import { enabledToolsOf, type ToolId } from "../../domain/tools/tools.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";

/**
 * The tools the state at `stateOptions` switches on. A run with no state location reads nothing,
 * and a state that is missing, unreadable or of another format switches none on, so help, guides
 * and completion still answer.
 */
export const switchedOnTools = (stateOptions: StateOptions) =>
  stateOptions.stateDirectory === undefined && stateOptions.homeDirectory === undefined
    ? Effect.succeed<ReadonlyArray<ToolId>>([])
    : readInvocationSnapshot(stateOptions).pipe(
        Effect.map(({ state }) => enabledToolsOf(state.data)),
        Effect.orElseSucceed((): ReadonlyArray<ToolId> => []),
      );
