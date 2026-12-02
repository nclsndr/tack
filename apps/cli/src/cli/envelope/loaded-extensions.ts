import type { ExtensionId, ExtensionImplementation } from "@tackup/definitions";
import { Effect } from "effect";
import type { SlotServices } from "../../features/extensions/slot-contract.ts";
import { ExtensionModules } from "../../services/extension-modules.ts";
import type { RouteServices } from "./route-services.ts";

/** One extension as the core runs it, over the services the core provides. */
export type LoadedExtension = ExtensionImplementation<ExtensionId, RouteServices, SlotServices>;

/**
 * One extension a run loaded, as the core runs it: the composition root checked each package
 * against the services the core provides, which the modules service names loosely.
 */
const asLoadedOne = (extension: ExtensionImplementation<ExtensionId, unknown, unknown>) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `bootstrap/extension-modules.ts` checks every package against `RouteServices` and `SlotServices`.
  extension as LoadedExtension;

/** The extensions a run loaded, as the core runs them. */
export const asLoaded = (
  extensions: ReadonlyArray<ExtensionImplementation<ExtensionId, unknown, unknown>>,
): ReadonlyArray<LoadedExtension> => extensions.map(asLoadedOne);

/** Loads one extension's implementation, the first time a run needs it. */
export const loadExtension = (id: ExtensionId) =>
  ExtensionModules.use((modules) => modules.load(id)).pipe(Effect.map(asLoadedOne));
