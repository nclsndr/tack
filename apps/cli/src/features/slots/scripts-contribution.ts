import type { ExtensionSlots, ScriptsHost } from "@tackup/definitions";
import { Effect } from "effect";
import type { RunHistory } from "../../services/execution-platform.ts";
import { scriptsCheck } from "../execution/history-doctor.ts";

/** What scripts puts in the core's slots: the `scripts` doctor check of the retained runs. */
export const scriptsSlots: ExtensionSlots<"scripts", ScriptsHost | RunHistory> = {
  id: "scripts",
  doctorChecks: (state, _status, next) => Effect.map(scriptsCheck(state, next), (check) => [check]),
};
