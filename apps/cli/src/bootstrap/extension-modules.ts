import type { ExtensionId, ExtensionImplementation } from "@tackup/definitions";
import type { Reader } from "@tackup/extension-docs/services/reader";
import type { ReaderCorpus } from "@tackup/extension-docs/services/reader-corpus";
import type {
  ExecutionWorker,
  RunHistory,
} from "@tackup/extension-scripts/services/execution-platform";
import { Effect, Layer } from "effect";
import type { RouteServices } from "../cli/envelope/route-services.ts";
import type { SlotServices } from "../features/extensions/slot-contract.ts";
import { ExtensionModules } from "../services/extension-modules.ts";

/** The services the extensions declare and use, which the core never names. */
type ExtensionServices = Reader | ReaderCorpus | ExecutionWorker | RunHistory;

/**
 * The one module that loads the extension packages, each when a run first needs it. The check
 * against the extension list makes a missing extension a compile error, and each package's
 * services must be ones the core provides or the extensions' own.
 */
const extensionModules: {
  readonly [Id in ExtensionId]: () => Promise<{
    readonly default: ExtensionImplementation<
      Id,
      RouteServices | ExtensionServices,
      SlotServices | ExtensionServices
    >;
  }>;
} = {
  docs: () => import("@tackup/extension-docs"),
  scripts: () => import("@tackup/extension-scripts"),
};

/** Loads an extension's package the first time a run asks for it, over the extensions' services. */
export const ExtensionModulesLive = Layer.effect(
  ExtensionModules,
  Effect.map(Effect.context<ExtensionServices>(), (services) => ({
    load: (id) =>
      Effect.promise(
        (): Promise<{ readonly default: ExtensionImplementation<ExtensionId, unknown, unknown> }> =>
          extensionModules[id](),
      ).pipe(Effect.map((module) => module.default)),
    services,
  })),
);
