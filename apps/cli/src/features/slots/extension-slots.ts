import type { ExtensionId } from "@tackup/definitions";
import { Context, Effect } from "effect";
import type { State } from "../../domain/state/state-schema.ts";
import { docsSlots } from "../docs/docs-contribution.ts";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";

/**
 * The contribution of every extension Tack is built with. A test replaces it to run a slot without
 * an extension's contribution.
 */
export const ExtensionContributions = Context.Reference<ReadonlyArray<ExtensionSlots>>(
  "tack/cli/features/slots/extension-slots/ExtensionContributions",
  { defaultValue: () => [docsSlots] },
);

/** One slot's name. */
type Slot = Exclude<keyof ExtensionSlots, "id">;

/**
 * What the extensions the state enables put in one slot, in the order Tack lists them, each with
 * the extension that owns it. An enabled extension that leaves the slot empty is not listed.
 */
export const filledSlots = <Name extends Slot>(state: State, slot: Name) =>
  Effect.map(ExtensionContributions, (contributions) =>
    contributions.flatMap((contribution) => {
      const fill = contribution[slot];
      return state.data.enabledExtensions?.includes(contribution.id) === true && fill !== undefined
        ? [{ owner: contribution.id satisfies ExtensionId, fill }]
        : [];
    }),
  );
