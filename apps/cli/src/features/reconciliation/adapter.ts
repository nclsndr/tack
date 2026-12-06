import { pendingRemovalsOf } from "../../domain/links/link-record-schema.ts";
import { Effect, Schema } from "effect";

import {
  AdapterIdSchema,
  EnabledAdaptersSchema,
  type AdapterId,
} from "../../domain/adapters/adapter-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";
import type { StateMutation, StateOptions } from "../../services/state-store.ts";
import { type State } from "../../domain/state/state-schema.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";

/** Reports `adapter enable` changes that conflict with cleanup-aware disablement. */
export class AdapterDisablementRequiredError extends Schema.TaggedError<AdapterDisablementRequiredError>()(
  "AdapterDisablementRequiredError",
  {
    adapters: EnabledAdaptersSchema,
    code: Schema.Literal("adapter-reenablement-blocked"),
    message: Schema.String,
  },
) {}

/** Reports a one-invocation adapter override that names adapters the machine has not enabled. */
export class AdapterNotEnabledError extends Schema.TaggedError<AdapterNotEnabledError>()(
  "AdapterNotEnabledError",
  {
    /** The requested adapters that are not enabled, in canonical order. */
    adapters: EnabledAdaptersSchema,
    code: Schema.Literal("adapter-not-enabled"),
    enabledAdapters: EnabledAdaptersSchema,
    message: Schema.String,
  },
) {}

/** What enabling adapters in a state changes: the enabled adapters after it and whether they changed. */
export type SetEnabledAdaptersResult = {
  readonly changed: boolean;
  readonly enabledAdapters: ReadonlyArray<AdapterId>;
};

/** The `adapter` payload: the adapters enabled in state. */
export const AdapterListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("adapters"),
  enabledAdapters: Schema.Array(AdapterIdSchema),
});

/** Invocation-only adapter selection options. */
export type AdapterInvocationOptions = {
  /** An explicitly supplied empty array selects no adapters for this invocation. */
  readonly adapterOverride?: ReadonlyArray<AdapterId>;
};

const enabledAdaptersFrom = (state: State): ReadonlyArray<AdapterId> => state.data.enabledAdapters;

const sameAdapters = (left: ReadonlyArray<AdapterId>, right: ReadonlyArray<AdapterId>) =>
  left.length === right.length && left.every((adapter, index) => adapter === right[index]);

const canonicalizeAdapters = (adapters: ReadonlyArray<AdapterId>) =>
  [...adapters].sort(compareCodeUnits);

const pendingDisablementsFor = (
  state: State,
  requested: ReadonlyArray<AdapterId>,
): ReadonlyArray<AdapterId> => {
  const requestedAdapters = new Set(requested);
  return canonicalizeAdapters([
    ...new Set(
      pendingRemovalsOf(state.data.links).flatMap((pending) =>
        pending.cause === "adapter-disable" && requestedAdapters.has(pending.evidence.adapter)
          ? [pending.evidence.adapter]
          : [],
      ),
    ),
  ]);
};

/**
 * Adds `adapters` to the enabled ones of `state` without changing the others. It refuses an adapter
 * whose disablement cleanup is still owed.
 */
export const enableAdaptersIn = (
  state: State,
  adapters: ReadonlyArray<AdapterId>,
): Effect.Effect<StateMutation<SetEnabledAdaptersResult>, AdapterDisablementRequiredError> => {
  const existing = enabledAdaptersFrom(state);
  const enabled = canonicalizeAdapters([...new Set([...existing, ...adapters])]);
  const pendingDisablements = pendingDisablementsFor(state, enabled);
  if (pendingDisablements.length > 0)
    return Effect.fail(
      new AdapterDisablementRequiredError({
        adapters: pendingDisablements,
        code: "adapter-reenablement-blocked",
        message: "Adapters cannot be enabled until their pending disablement cleanup settles.",
      }),
    );
  if (sameAdapters(existing, enabled))
    return Effect.succeed({ state, value: { changed: false, enabledAdapters: existing } });
  return Effect.succeed({
    state: { ...state, data: { ...state.data, enabledAdapters: enabled } },
    value: { changed: true, enabledAdapters: enabled },
  });
};

/** Lists the persisted machine-level enabled adapters in canonical order. */
export const listEnabledAdapters = Effect.fn("reconciliation.listEnabledAdapters")(function* (
  options: StateOptions,
) {
  const { state } = yield* readInvocationSnapshot(options);
  return enabledAdaptersFrom(state);
});

/**
 * Resolves persisted enablement and an optional one-invocation override. An override only narrows
 * the enabled adapters: it refuses an adapter the machine has not enabled, because no later sync
 * would maintain the links it delivers.
 */
export const resolveEffectiveAdapters = (
  persisted: ReadonlyArray<AdapterId>,
  options: AdapterInvocationOptions = {},
): Effect.Effect<ReadonlyArray<AdapterId>, AdapterNotEnabledError> => {
  if (options.adapterOverride === undefined) return Effect.succeed(canonicalizeAdapters(persisted));
  const requested = canonicalizeAdapters(options.adapterOverride);
  const notEnabled = requested.filter((adapter) => persisted.includes(adapter) === false);
  return notEnabled.length === 0
    ? Effect.succeed(requested)
    : Effect.fail(
        new AdapterNotEnabledError({
          adapters: notEnabled,
          code: "adapter-not-enabled",
          enabledAdapters: canonicalizeAdapters(persisted),
          message: `Adapters ${notEnabled.join(", ")} are not enabled.`,
        }),
      );
};
