import type { Effect } from "effect";
import type { AnySpec } from "./command.ts";
import type { HostError, StateHandle } from "./docs-host.ts";
import type { ExtensionHost } from "./extension-host.ts";
import type { ExtensionId } from "./extensions.ts";
import type { ExtensionFailure } from "./failure.ts";
import type { ImplementedCommand } from "./implementation.ts";
import type { ExtensionSlots } from "./slots.ts";
import type { ViewKit } from "./view-kit.ts";

/** One change the explorer stages through an extension: attaching or detaching one of its resources. */
type ExplorerChange<Services> = (
  this: void,
  state: StateHandle,
  projectName: string,
  reference: string,
) => Effect.Effect<void, ExtensionFailure | HostError, Services>;

/**
 * What an extension package's default export gives the core: its commands, its slots, and the
 * changes the explorer stages through it. `Services` names the services its commands and explorer
 * changes use, and `SlotServices` those its slots use, which the core provides.
 */
export type ExtensionImplementation<
  Id extends ExtensionId = ExtensionId,
  Services = never,
  SlotServices = Services,
> = {
  readonly id: Id;
  /** Its commands in the order of their specs, with their text views over the core's view kit. */
  commands(
    this: void,
    kit: ViewKit,
  ): ReadonlyArray<ImplementedCommand<AnySpec, ExtensionHost<Services>>>;
  readonly slots: ExtensionSlots<Id, SlotServices>;
  readonly explorer?: {
    readonly attach: ExplorerChange<Services>;
    readonly detach: ExplorerChange<Services>;
  };
};
