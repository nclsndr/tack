import { Effect } from "effect";
import type { StateOptions } from "../../services/state-store.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { planSourceRegistration, relocateSource } from "../sources/source.ts";
import { resolveSourceReference } from "../sources/source-reference.ts";
import { stageNamedSource } from "./source-add.ts";

/**
 * Points the registered source an operand names at a new folder. The operand follows the target
 * grammar: its label, its registration ID or the folder it was registered at, which may be gone.
 * The source at its new folder meets the rules of names `source add` applies, before anything is
 * written; a folder another registration holds is refused by the relocation itself.
 */
export const relocateNamedSource = Effect.fn("sources.relocateNamedSource")(function* (
  stateOptions: StateOptions,
  request: { readonly source: string; readonly sourcePath: string },
) {
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const named = yield* resolveSourceReference(yield* snapshot.sourceInspections, request.source);
  const { source, existing } = yield* planSourceRegistration(snapshot.state, request.sourcePath);
  if (existing === undefined) yield* stageNamedSource(snapshot, source, named.registration);
  return yield* relocateSource(stateOptions, {
    registrationId: named.registration.id,
    sourcePath: request.sourcePath,
  });
});
