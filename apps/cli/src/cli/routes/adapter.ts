import { Effect, Schema } from "effect";
import { adapterDisable, adapterEnable, adapterList } from "../commands/adapter.ts";
import {
  AdapterEnablementApplicationSchema,
  AdapterEnablementPlanSchema,
  enableAdapters,
  type AdapterEnablementExecution,
} from "../../features/reconciliation/adapter-enablement.ts";
import { listEnabledAdapters } from "../../features/reconciliation/agent.ts";
import { disableAdapter } from "../../features/removal/adapter-disablement.ts";
import { removalOutcome, syncOutcome, toJson } from "../envelope/outcomes.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import { adapterEnableView } from "../human/adapter-enable.ts";
import { adapterListView } from "../human/inspection-lists.ts";
import { adapterDisableView } from "../human/removal-views.ts";
import { afterSync } from "./sync.ts";
import { cwdOrCurrent, implement } from "./route.ts";

const strict = { onExcessProperty: "error" } as const;
const validPlan = Schema.decodeUnknownSync(AdapterEnablementPlanSchema, strict);
const validApplication = Schema.decodeUnknownSync(AdapterEnablementApplicationSchema, strict);

/**
 * Presents what enabling adapters planned and applied. Its sync part is exactly the payload of
 * `tack sync --all` limited to the named adapters, with that sync's diagnostics and classification:
 * a link in the way makes it partial.
 */
const enablementOutcome = ({ plan, applied }: AdapterEnablementExecution): PublicOutcome => {
  const sync = syncOutcome(
    { plan: plan.sync, ...(applied === undefined ? {} : { applied: applied.sync }) },
    undefined,
  );
  return {
    classification: sync.classification,
    diagnostics: sync.diagnostics,
    plan: toJson(
      validPlan({
        kind: "adapter-enablement-plan",
        adapters: plan.adapters,
        enabledAdapters: plan.enabledAdapters,
        toEnable: plan.toEnable,
        sync: sync.plan,
      }),
    ),
    ...(applied === undefined
      ? {}
      : {
          applied: toJson(
            validApplication({
              kind: "adapter-enablement-application",
              enabledAdapters: applied.enabledAdapters,
              sync: sync.applied,
            }),
          ),
        }),
  };
};

/** `tack adapter`: the enabled adapters. */
const listCommand = implement(adapterList, {
  run: (_, { stateOptions, outcome }) =>
    listEnabledAdapters(stateOptions).pipe(
      Effect.map((enabledAdapters) => outcome.result({ enabledAdapters })),
    ),
  view: adapterListView,
});

/** `tack adapter enable`: preview enabling adapters and linking them everywhere; `--apply` writes. */
const enableCommand = implement(adapterEnable, {
  // It plans the user target among every target.
  needsHome: () => true,
  run: ({ adapters, apply }, { stateOptions }) =>
    cwdOrCurrent(undefined).pipe(
      Effect.flatMap((cwd) => enableAdapters(stateOptions, adapters, { apply, cwd })),
      Effect.tap((execution) => afterSync(stateOptions, execution.applied !== undefined)),
      Effect.map(enablementOutcome),
    ),
  view: adapterEnableView,
});

/** `tack adapter disable`: preview removing an adapter's links everywhere; `--apply` writes. */
const disableCommand = implement(adapterDisable, {
  run: ({ adapter, apply }, { stateOptions }) =>
    disableAdapter(stateOptions, adapter, { apply }).pipe(
      Effect.map((execution) =>
        removalOutcome(execution, {
          planned: [execution.plan.removal],
          applied: execution.applied === undefined ? undefined : [execution.applied.removal],
        }),
      ),
    ),
  view: adapterDisableView,
});

/** The `adapter` group: list, enable and disable the coding-agent adapters. */
export const adapterCommands = [listCommand, enableCommand, disableCommand] as const;
