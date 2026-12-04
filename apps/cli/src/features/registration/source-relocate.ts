import { Effect } from "effect";
import type { StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { relocateSource } from "../sources/source.ts";
import { resolveSourceReference } from "../sources/source-reference.ts";

/**
 * Points the registered source an operand names at a new folder. The operand follows the target
 * grammar: its label, its registration ID or the folder it was registered at, which may be gone.
 */
export const relocateNamedSource = Effect.fn("sources.relocateNamedSource")(function* (
  stateOptions: StateOptions,
  request: { readonly source: string; readonly sourcePath: string },
) {
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const named = yield* resolveSourceReference(yield* snapshot.sourceInspections, request.source);
  return yield* relocateSource(stateOptions, {
    registrationId: named.registration.id,
    sourcePath: request.sourcePath,
  });
});
