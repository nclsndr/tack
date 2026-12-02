import type { AnySpec } from "./command.ts";
import type { ExtensionHost } from "./extension-host.ts";
import type { ExtensionId } from "./extensions.ts";
import type { ImplementedCommand } from "./implementation.ts";
import type { ExtensionSlots } from "./slots.ts";
import type { ViewKit } from "./view-kit.ts";

/**
 * What an extension package's default export gives the core: its commands and its slots. `Services`
 * names the services its commands use, and `SlotServices` those its slots use, which the core
 * provides.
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
};
