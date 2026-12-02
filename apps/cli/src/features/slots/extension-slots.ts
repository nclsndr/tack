import { type ExtensionId, fillsSlot, type SlotName } from "@tackup/definitions";
import { Context, Effect } from "effect";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";

/** One extension's slots, loaded when a slot it fills is first called. */
type Contribution = { readonly id: ExtensionId; readonly load: Effect.Effect<ExtensionSlots> };

/**
 * The extensions a run can load the slots of, which the host provides; without one, no extension
 * contributes.
 */
export const ExtensionContributions = Context.Reference<ReadonlyArray<Contribution>>(
  "tack/cli/features/slots/extension-slots/ExtensionContributions",
  { defaultValue: () => [] },
);

/**
 * What the enabled extensions, as the state lists them, put in one slot, in the order Tack lists
 * them, each with the extension that owns it. An enabled extension that leaves the slot empty is
 * not listed, and not loaded.
 */
export const filledSlots = Effect.fnUntraced(function* <Name extends SlotName>(
  enabled: ReadonlyArray<ExtensionId> | undefined,
  slot: Name,
) {
  const contributions = (yield* ExtensionContributions).filter(
    ({ id }) => enabled?.includes(id) === true && fillsSlot(id, slot),
  );
  return yield* Effect.forEach(contributions, ({ id, load }) =>
    Effect.map(load, (slots) => ({ owner: id, fill: slots[slot] })),
  ).pipe(
    Effect.map((fills) =>
      fills.flatMap(({ owner, fill }) => (fill === undefined ? [] : [{ owner, fill }])),
    ),
  );
});
