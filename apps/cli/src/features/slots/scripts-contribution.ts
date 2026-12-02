import { Effect } from "effect";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";
import { scriptsCheck } from "../execution/history-doctor.ts";

/** What scripts puts in the core's slots: the `scripts` doctor check of the retained runs. */
export const scriptsSlots: ExtensionSlots = {
  id: "scripts",
  doctorChecks: (stateOptions, _status, next) =>
    Effect.map(scriptsCheck(stateOptions, next), (check) => [check]),
};
