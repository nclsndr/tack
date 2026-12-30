import {
  defineCommand,
  InvocationIssue,
  previewApply,
  compareCodeUnits,
} from "@tackup/definitions";
import { Effect, Option, Schema } from "effect";
import { Argument, Flag } from "effect/cli";
import { AdapterIdSchema, type AdapterId } from "../../domain/adapters/adapter-schema.ts";
import {
  AdapterEnablementApplicationSchema,
  AdapterEnablementPlanSchema,
} from "../../features/reconciliation/adapter-enablement.ts";
import { AdapterListPayloadSchema } from "../../features/reconciliation/adapter.ts";
import {
  AdapterDisablementPlanSchema,
  AdapterDisablementResultSchema,
} from "../../features/removal/adapter-disablement.ts";
import { cleanupDetailsFlag } from "./flag-utils.ts";
import { registeredListRow } from "./help-rows.ts";

/** Decodes, deduplicates, and canonically orders adapter arguments. */
export const decodeAdapters = (adapters: ReadonlyArray<AdapterId>) =>
  Schema.decodeUnknownEffect(
    Schema.Array(AdapterIdSchema).check(
      Schema.makeFilter((values) =>
        new Set(values).size === values.length ? [] : ["Adapter IDs must be unique."],
      ),
    ),
  )(adapters).pipe(
    Effect.map((decoded) => [...decoded].sort(compareCodeUnits)),
    Effect.mapError(
      () =>
        new InvocationIssue({
          code: "invalid-flag",
          message: `Adapters must be unique IDs from: ${AdapterIdSchema.literals.join(", ")}.`,
        }),
    ),
  );

const adapterArgument = Argument.Literals("adapter", AdapterIdSchema.literals).pipe(
  Argument.withDescription(`Adapter ID: ${AdapterIdSchema.literals.join(", ")}`),
);

/** `tack adapter`: the enabled adapters. */
export const adapterList = defineCommand({
  tag: "adapter-list",
  owner: "core",
  grammar: {},
  writes: "nothing",
  payloads: { result: AdapterListPayloadSchema },
  help: {
    row: registeredListRow,
    description:
      "Enable and disable the adapters that link resources into agent harnesses; bare, list the enabled ones and those not enabled",
    examples: [{ command: "tack adapter" }],
  },
});

/** `tack adapter enable`: enable adapters and link them on every target. */
export const adapterEnable = defineCommand({
  tag: "adapter-enable",
  owner: "core",
  grammar: { adapters: adapterArgument.pipe(Argument.variadic()), ...previewApply },
  decode: ({ adapters, apply }) =>
    decodeAdapters(adapters).pipe(Effect.map((decoded) => ({ adapters: decoded, apply }))),
  operands: { adapter: "adapters" },
  writes: "files",
  userTarget: "always",
  inverse: "adapter-disable",
  payloads: { plan: AdapterEnablementPlanSchema, applied: AdapterEnablementApplicationSchema },
  help: {
    row: {
      group: "set-up",
      usage: "adapter enable [<adapter>...]",
      summary: "choose the adapters that receive links, and link them",
    },
    description:
      "Enable adapters beside the enabled ones and link them on every target; --apply enables, then links",
    examples: [
      { command: "tack adapter enable claude codex cursor" },
      { command: "tack adapter enable cursor --apply" },
    ],
  },
});

/** `tack adapter disable`: remove an adapter's links on every target, then disable it. */
export const adapterDisable = defineCommand({
  tag: "adapter-disable",
  owner: "core",
  grammar: { adapter: adapterArgument, ...previewApply, details: cleanupDetailsFlag },
  operands: { adapter: "adapters" },
  writes: "files",
  inverse: "adapter-enable",
  payloads: { plan: AdapterDisablementPlanSchema, applied: AdapterDisablementResultSchema },
  help: {
    row: {
      group: "maintain",
      usage: "adapter disable <adapter>",
      summary: "remove an adapter and the links no other harness reads",
    },
    description:
      "Remove an adapter's managed links on every target, except those in a folder another enabled adapter's harness reads; --apply cleans up, then disables it",
    examples: [
      { command: "tack adapter disable cursor" },
      { command: "tack adapter disable cursor --apply" },
    ],
  },
});

/** A repeatable `--adapter ID` flag, documented as optional, that yields the IDs it was given. */
export const repeatableAdapterFlag = (description: string) =>
  // `Flag.optional` keeps the repeatable flag documented as optional.
  Flag.optional(Flag.Literals("adapter", AdapterIdSchema.literals).pipe(Flag.atLeast(0))).pipe(
    // Coverage skip: Flag.atLeast(0) always yields a list, so the empty fallback never runs.
    /* v8 ignore next -- @preserve */
    Flag.map((values) => Option.getOrElse(values, () => [])),
    Flag.withDescription(description),
  );
