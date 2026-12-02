import type { ExtensionId, ExtensionImplementation } from "@tackup/definitions";
import { Effect } from "effect";
import type { SlotServices } from "../../features/extensions/slot-contract.ts";
import { ExtensionModules } from "../../services/extension-modules.ts";
import type { RouteServices } from "./route-services.ts";

/**
 * One extension as the core runs it, over the services the core provides. A run also provides the
 * extensions' own services, which `ExtensionModules` holds.
 */
export type LoadedExtension = ExtensionImplementation<ExtensionId, RouteServices, SlotServices>;

/**
 * An extension's implementation as the core runs it: the composition root checked each package
 * against the services the core provides, which the modules service names loosely.
 */
export const asLoaded = (extension: ExtensionImplementation<ExtensionId, unknown, unknown>) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `bootstrap/extension-modules.ts` checks every package against `RouteServices`, `SlotServices` and the extensions' own services.
  extension as LoadedExtension;

/** Loads one extension's implementation, the first time a run needs it. */
export const loadExtension = (id: ExtensionId) =>
  ExtensionModules.use((modules) => modules.load(id)).pipe(Effect.map(asLoaded));
