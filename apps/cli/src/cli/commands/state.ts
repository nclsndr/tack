import {
  defineCommand,
  defineGroup,
  type HelpRow,
  previewApply,
  booleanFlag,
} from "@tackup/definitions";
import { Effect } from "effect";
import { RemovalResultSchema } from "../../domain/reconciliation/removal-schema.ts";
import { SelectedRemovalPlanSchema } from "../../features/removal/selected-removal.ts";
import { StateInitializationPayloadSchema } from "../../services/state-store.ts";
import { cleanupDetailsFlag } from "./flag-utils.ts";
import { allFlag, cwdFlag, projectFlag, selectorFrom, userFlag } from "./target-selector.ts";

const targetRule =
  "Bare selects the containing project; --all selects every project and the user target.";

/** The `state` group: explicit state setup, scoped cleanup and the full reset. */
const stateGroup = defineGroup({
  name: "state",
  owner: "core",
  shared: {},
  description: `Initialize and clean Tack state. ${targetRule}`,
});

/** What a cleanup plans and removes. */
const stateRemoval = { plan: SelectedRemovalPlanSchema, applied: RemovalResultSchema } as const;

/** The row `state clean` and `state reset` share. */
const cleanupRow: HelpRow = {
  group: "maintain",
  usage: "state clean | state reset",
  summary: "remove managed links, or links and all state",
};

/** `tack state init`: create Tack state; safe to repeat. */
export const stateInit = defineCommand({
  tag: "state-init",
  owner: "core",
  group: stateGroup,
  grammar: {},
  writes: "intent",
  payloads: { applied: StateInitializationPayloadSchema },
  help: {
    row: { group: "set-up", usage: "state init", summary: "create Tack state" },
    description: "Initialize Tack state explicitly; safe to repeat",
    examples: [{ command: "tack state init" }],
  },
});

/** `tack state clean`: preview the cleanup of selected managed links, or only retry obligations. */
export const stateClean = defineCommand({
  tag: "state-clean",
  owner: "core",
  group: stateGroup,
  grammar: {
    ...previewApply,
    pending: booleanFlag("pending", "Retry pending removals and removing roots only"),
    cwd: cwdFlag,
    all: allFlag,
    projectName: projectFlag,
    user: userFlag,
    details: cleanupDetailsFlag,
  },
  decode: ({ apply, pending, cwd, all, projectName, user, details }) =>
    selectorFrom({ projectName, user, all, cwd }).pipe(
      Effect.map((selector) => ({
        apply,
        pending,
        details,
        ...(cwd === undefined ? {} : { cwd }),
        selector,
      })),
    ),
  writes: "files",
  userTarget: "selected",
  payloads: stateRemoval,
  help: {
    row: cleanupRow,
    description:
      "Preview removing the managed links and hook entries of the selected target; --pending only retries pending removals",
    examples: [
      { command: "tack state clean --project demo" },
      { command: "tack state clean --pending --user --apply" },
    ],
  },
});

/** `tack state reset`: preview removing every managed link and all Tack state. */
export const stateReset = defineCommand({
  tag: "state-reset",
  owner: "core",
  group: stateGroup,
  grammar: { ...previewApply, details: cleanupDetailsFlag },
  writes: "files",
  payloads: stateRemoval,
  help: {
    row: cleanupRow,
    description:
      "Preview removing every managed link, hook entry and all Tack state; --apply deletes state only after cleanup settles",
    examples: [{ command: "tack state reset" }, { command: "tack state reset --apply" }],
  },
});
