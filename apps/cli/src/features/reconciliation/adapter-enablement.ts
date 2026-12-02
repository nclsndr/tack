import { everyOwnerLeftOut } from "@tackup/definitions";
import { Effect, Schema } from "effect";
import {
  AgentAdapterIdSchema,
  EnabledAdaptersSchema,
  type AgentAdapterId,
} from "../../domain/agents/agent-adapter-schema.ts";
import { SyncApplicationSchema, SyncPlanSchema } from "../../domain/reconciliation/sync-schema.ts";
import type { StateOptions } from "../../services/state-store.ts";
import {
  makeCommandSnapshot,
  readInvocationSnapshot,
  type CommandSnapshot,
} from "../snapshot/command-snapshot.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";
import { enableAdaptersIn } from "./agent.ts";
import { applySyncPlan, planSync, type SyncApplication, type SyncPlan } from "./sync-command.ts";

/** What enabling adapters plans: the setting it records and the links it creates on every target. */
export const AdapterEnablementPlanSchema = Schema.Struct({
  kind: Schema.Literal("adapter-enablement-plan"),
  adapters: EnabledAdaptersSchema.annotate({ description: "The adapters the command named." }),
  enabledAdapters: EnabledAdaptersSchema.annotate({
    description: "The adapters enabled before this run; enabling never disables one.",
  }),
  toEnable: Schema.Array(AgentAdapterIdSchema).annotate({
    description: "The named adapters that are not enabled yet.",
  }),
  sync: SyncPlanSchema.annotate({
    description:
      "The plan tack sync --all makes for the named adapters once they are enabled: their links on every target.",
  }),
});

/** What applying an adapter enablement plan recorded and linked. */
export const AdapterEnablementApplicationSchema = Schema.Struct({
  kind: Schema.Literal("adapter-enablement-application"),
  enabledAdapters: EnabledAdaptersSchema.annotate({
    description: "The adapters enabled after this run.",
  }),
  sync: SyncApplicationSchema,
});

/** The typed plan of one adapter enablement, before it becomes a payload. */
type AdapterEnablementPlan = {
  readonly adapters: ReadonlyArray<AgentAdapterId>;
  readonly enabledAdapters: ReadonlyArray<AgentAdapterId>;
  readonly toEnable: ReadonlyArray<AgentAdapterId>;
  readonly sync: SyncPlan;
};

/** What one adapter enablement planned, and what its `--apply` wrote. */
export type AdapterEnablementExecution = {
  readonly plan: AdapterEnablementPlan;
  readonly applied?: {
    readonly enabledAdapters: ReadonlyArray<AgentAdapterId>;
    readonly sync: SyncApplication;
  };
};

/**
 * Plans enabling `adapters` from `snapshot`: the adapters it adds, and the sync of every target
 * limited to them, planned as if they were enabled. It writes nothing.
 */
const planEnablement = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  adapters: ReadonlyArray<AgentAdapterId>,
  cwd: string,
  snapshot: CommandSnapshot,
) {
  const enabledAdapters = snapshot.state.data.enabledAdapters;
  const enabling = yield* enableAdaptersIn(snapshot.state, adapters);
  const sync = yield* planSync(
    stateOptions,
    {
      adapterOverride: adapters,
      apply: true,
      cwd,
      includeOptional: false,
      ...everyOwnerLeftOut,
      selector: { _tag: "all" },
    },
    yield* makeCommandSnapshot(enabling.state, snapshot),
  );
  return {
    adapters,
    enabledAdapters,
    toEnable: adapters.filter((adapter) => enabledAdapters.includes(adapter) === false),
    sync,
  } satisfies AdapterEnablementPlan;
});

/**
 * Enables `adapters` in addition to the enabled ones and links them on every target, as
 * `adapter disable` unlinks one everywhere. Without `apply` it only plans. With it, under one
 * writer session, it plans, records the setting, then applies the sync; a link in the way leaves
 * the setting recorded and the run partial, as a sync does. A state the run creates enables only
 * the named adapters, not the agents found in the home.
 */
export const enableAdapters = Effect.fn("reconciliation.enableAdapters")(function* (
  { initialAdapters: _detected, ...stateOptions }: StateOptions,
  adapters: ReadonlyArray<AgentAdapterId>,
  options: { readonly apply: boolean; readonly cwd: string },
) {
  if (options.apply === false) {
    const preview: AdapterEnablementExecution = {
      plan: yield* planEnablement(
        stateOptions,
        adapters,
        options.cwd,
        yield* readInvocationSnapshot(stateOptions),
      ),
    };
    return preview;
  }
  return yield* withCommandWriter(
    stateOptions,
    (writer, snapshot) =>
      Effect.gen(function* () {
        const plan = yield* planEnablement(stateOptions, adapters, options.cwd, snapshot);
        if (plan.toEnable.length > 0)
          yield* writer.checkpoint((state) => enableAdaptersIn(state, plan.toEnable));
        const execution: AdapterEnablementExecution = {
          plan,
          applied: {
            enabledAdapters: writer.current().data.enabledAdapters,
            sync: yield* applySyncPlan(writer, plan.sync),
          },
        };
        return execution;
      }),
    true,
  );
});
