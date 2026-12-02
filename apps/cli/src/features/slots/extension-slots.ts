import type { ExtensionId } from "@tackup/definitions";
import { Context, Effect } from "effect";
import { docsSlots } from "@tackup/extension-docs/slots";
import { scriptsSlots } from "@tackup/extension-scripts/slots";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";

/**
 * The contribution of every extension Tack is built with. A test replaces it to run a slot without
 * an extension's contribution.
 */
export const ExtensionContributions = Context.Reference<ReadonlyArray<ExtensionSlots>>(
  "tack/cli/features/slots/extension-slots/ExtensionContributions",
  { defaultValue: () => [docsSlots, scriptsSlots] },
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
