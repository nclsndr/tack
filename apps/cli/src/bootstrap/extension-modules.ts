import type { ExtensionId, ExtensionImplementation } from "@tackup/definitions";
import { Effect, Layer } from "effect";
import type { RouteServices } from "../cli/envelope/route-services.ts";
import type { SlotServices } from "../features/extensions/slot-contract.ts";
import { ExtensionModules } from "../services/extension-modules.ts";

/**
 * The one module that loads the extension packages, each when a run first needs it. The check
 * against the extension list makes a missing extension a compile error, and each package's
 * services must be ones the core provides.
 */
const extensionModules: {
  readonly [Id in ExtensionId]: () => Promise<{
    readonly default: ExtensionImplementation<Id, RouteServices, SlotServices>;
  }>;
} = {
  docs: () => import("@tackup/extension-docs"),
  scripts: () => import("@tackup/extension-scripts"),
};

/** Loads an extension's package the first time a run asks for it. */
export const ExtensionModulesLive = Layer.succeed(ExtensionModules, {
  load: (id) =>
    Effect.promise(
      (): Promise<{ readonly default: ExtensionImplementation<ExtensionId, unknown, unknown> }> =>
        extensionModules[id](),
    ).pipe(Effect.map((module) => module.default)),
});
