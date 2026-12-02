import type { ExtensionId, ExtensionImplementation } from "@tackup/definitions";
import { Context, type Effect } from "effect";

/**
 * Loads one extension's implementation on first use, so a run loads only the extensions enabled on
 * this machine. The composition root checks each module against the services the core provides;
 * this service names them loosely so `services` never names the CLI's own types.
 */
export class ExtensionModules extends Context.Service<
  ExtensionModules,
  {
    readonly load: (
      id: ExtensionId,
    ) => Effect.Effect<ExtensionImplementation<ExtensionId, unknown, unknown>>;
  }
>()("tack/cli/services/extension-modules/ExtensionModules") {}
