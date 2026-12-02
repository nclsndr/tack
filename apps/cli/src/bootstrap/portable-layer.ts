import { Layer } from "effect";
import { DocsHostLive } from "../cli/host/docs-host.ts";
import { ScriptsHostLive } from "../cli/host/scripts-host.ts";
import { ExtensionModulesLive } from "./extension-modules.ts";
import { DestinationLive } from "../platform/filesystem/destination-observation.ts";
import { StateStoreLive } from "../platform/state/state.ts";

/**
 * The layers that run on any file system Effect can reach: Tack state, destination observation, the
 * hosts the extensions ask and the loader of their packages. They need `FileSystem`, `Path` and `Crypto`,
 * and the services of the extensions.
 */
export const PortableLive = Layer.mergeAll(
  StateStoreLive,
  DestinationLive,
  DocsHostLive,
  ScriptsHostLive,
  ExtensionModulesLive,
);
