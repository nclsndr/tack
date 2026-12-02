import { type ExtensionId, fillsSlot, type SourceResource } from "@tackup/definitions";
import type { Effect } from "effect";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { resourceKinds, type ResourceKind } from "../../domain/resources/kinds.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { slotProjectOf } from "../../features/extensions/slot-input.ts";
import { filledSlots } from "../../features/slots/extension-slots.ts";

/** The explorer slot of every enabled extension that fills it. */
export const explorerSlots = (state: State) =>
  filledSlots(state.data.enabledExtensions, "explorer");

export type ExplorerSlots = Effect.Success<ReturnType<typeof explorerSlots>>;

/** The extension whose rows a project attaches and detaches, for the kinds that have one. */
export const attachmentOwner = (kind: ResourceKind): ExtensionId | undefined => {
  const { owner } = resourceKinds[kind];
  return owner !== "core" && fillsSlot(owner, "explorer") ? owner : undefined;
};

/** One resource a project holds through an extension. */
export type Attached = SourceResource & { readonly owner: ExtensionId };

/** The resources a project holds through each extension, with the ones these layers bring it. */
export const attachedTo = (
  slots: ExplorerSlots,
  state: State,
  layers: ReadonlyArray<ResolvedProfileLayer>,
  projectName: string,
): ReadonlyArray<Attached> =>
  state.data.projects
    .filter((project) => project.name === projectName)
    .flatMap((project) =>
      slots.flatMap(({ owner, fill }) =>
        fill
          .attached(slotProjectOf(state, layers, owner, project))
          .map(({ sourceRegistrationId, name }) => ({ owner, sourceRegistrationId, name })),
      ),
    );

/** Whether a project holds one resource through an extension. */
export const isAttachedIn = (
  attachments: ReadonlyArray<Attached>,
  owner: ExtensionId,
  resource: SourceResource,
) =>
  attachments.some(
    (attached) =>
      attached.owner === owner &&
      attached.sourceRegistrationId === resource.sourceRegistrationId &&
      attached.name === resource.name,
  );
