import type { ExtensionId } from "@tackup/definitions";
import { Context, Effect } from "effect";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";

/**
 * The slots of the extensions this run loaded, which the host provides; without one, no extension
 * contributes.
 */
export const ExtensionContributions = Context.Reference<ReadonlyArray<ExtensionSlots>>(
  "tack/cli/features/slots/extension-slots/ExtensionContributions",
  { defaultValue: () => [] },
);

/** One slot's name. */
type Slot = Exclude<keyof ExtensionSlots, "id">;

/**
 * What the enabled extensions, as the state lists them, put in one slot, in the order Tack lists
 * them, each with the extension that owns it. An enabled extension that leaves the slot empty is
 * not listed.
 */
export const filledSlots = <Name extends Slot>(
  enabled: ReadonlyArray<ExtensionId> | undefined,
  slot: Name,
) =>
  Effect.map(ExtensionContributions, (contributions) =>
    contributions.flatMap((contribution) => {
      const fill = contribution[slot];
      return enabled?.includes(contribution.id) === true && fill !== undefined
        ? [{ owner: contribution.id satisfies ExtensionId, fill }]
        : [];
    }),
  );
