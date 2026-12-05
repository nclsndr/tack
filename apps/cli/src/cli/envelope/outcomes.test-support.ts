import type { Schema } from "effect";
import type { PublicOutcome } from "./public-outcome.ts";
import { removalOutcome, resultOutcome, toJson } from "./outcomes.ts";
import {
  commandDeclarations,
  type DeclaredPayload,
  type PayloadSlot,
} from "../commands/declarations.ts";

/** A payload schema whose `kind` literal names the response family and leads the payload. */
type KindedPayloadSchema = { readonly fields: { readonly kind: Schema.Literal<string> } };

/** A successful immediate mutation. */
export const appliedOutcome = (applied: unknown): PublicOutcome => ({
  applied: toJson(applied),
  classification: "success",
  diagnostics: [],
});

/** A successful preview, plus its application when one ran: a removal outcome with no removals. */
export const previewOutcome = (execution: {
  readonly plan: unknown;
  readonly applied?: unknown;
}): PublicOutcome => removalOutcome(execution, { planned: [], applied: undefined });

type Declarations = typeof commandDeclarations;

/** The commands that declare, for one slot, a schema led by a `kind` literal. */
type KindedTag<Slot extends PayloadSlot> = {
  readonly [Tag in keyof Declarations]: Declarations[Tag] extends {
    readonly [K in Slot]: KindedPayloadSchema;
  }
    ? Tag
    : never;
}[keyof Declarations];

/** The declarations of each slot, seen only through their kinded schema for that slot. */
const kindedDeclarations: {
  readonly [Slot in PayloadSlot]: {
    readonly [Tag in KindedTag<Slot>]: { readonly [K in Slot]: KindedPayloadSchema };
  };
} = { result: commandDeclarations, plan: commandDeclarations, applied: commandDeclarations };

/** What a producer returns for a declared slot: every field but the `kind` the schema adds. */
type PayloadFields<Tag extends KindedTag<Slot>, Slot extends PayloadSlot> = Omit<
  DeclaredPayload<Tag, Slot>,
  "kind"
>;

/** The payload of one command's slot, led by the `kind` of the schema its declaration names. */
const payloadAs = <Slot extends PayloadSlot, Tag extends KindedTag<Slot>>(
  tag: Tag,
  slot: Slot,
  fields: PayloadFields<Tag, Slot>,
) => ({ kind: kindedDeclarations[slot][tag][slot].fields.kind.literal, ...fields });

/** A test outcome of one command's result, led by the `kind` its declaration names. */
export const resultAs =
  <Tag extends KindedTag<"result">>(tag: Tag) =>
  (result: PayloadFields<Tag, "result">): PublicOutcome =>
    resultOutcome(payloadAs(tag, "result", result));

/** A test outcome of one command's applied payload, led by the `kind` its declaration names. */
export const appliedAs =
  <Tag extends KindedTag<"applied">>(tag: Tag) =>
  (applied: PayloadFields<Tag, "applied">): PublicOutcome =>
    appliedOutcome(payloadAs(tag, "applied", applied));
