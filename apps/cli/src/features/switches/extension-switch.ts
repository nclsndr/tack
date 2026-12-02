import { builtinSourceIdOf, type ExtensionId } from "@tackup/definitions";
import { Effect } from "effect";
import { compareCodeUnits } from "../../domain/identity/ordering.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { disableExtension } from "../extensions/extensions.ts";
import { runSyncCommand } from "../reconciliation/sync-command.ts";

/**
 * Switches an extension off, then, when that changed the switch and the extension ships skills,
 * runs the user sync that unlinks them: its built-in source has left the catalog. It reports the
 * links of those skills the sync removed.
 */
export const switchExtensionOff = Effect.fn("switches.switchExtensionOff")(function* (
  stateOptions: StateOptions,
  extension: ExtensionId,
  cwd: string,
) {
  const change = yield* disableExtension(stateOptions, extension);
  const sourceId = builtinSourceIdOf(extension);
  if (change.changed === false || sourceId === undefined) return change;
  const sync = yield* runSyncCommand(stateOptions, {
    apply: true,
    cwd,
    includeOptional: false,
    noDocs: false,
    selector: { _tag: "user" },
  });
  const unlinked = (sync.applied?.resources?.units ?? [])
    .flatMap((unit) => unit.actions)
    .flatMap((outcome) =>
      outcome._tag === "applied" &&
      outcome.action._tag === "link-remove" &&
      outcome.action.evidence.address.sourceRegistrationId === sourceId
        ? [outcome.action.destinationPath]
        : [],
    )
    .sort(compareCodeUnits);
  return { ...change, unlinked };
});
