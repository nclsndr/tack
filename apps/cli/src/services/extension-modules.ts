import type { ExtensionId, ExtensionImplementation } from "@tackup/definitions";
import { Context, type Effect } from "effect";

/**
 * Loads one extension's implementation on first use, so a run loads only the extensions enabled on
 * this machine. The composition root checks each module against the services the core provides and
 * the extensions' own; this service names them loosely so the core never names an extension's types.
 */
export class ExtensionModules extends Context.Service<
  ExtensionModules,
  {
    readonly load: (
      id: ExtensionId,
    ) => Effect.Effect<ExtensionImplementation<ExtensionId, unknown, unknown>>;
    /** The extensions' own services, which a run provides to their commands and slots. */
    readonly services: Context.Context<never>;
  }
>()("tack/cli/services/extension-modules/ExtensionModules") {}
