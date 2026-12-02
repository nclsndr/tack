import { Layer } from "effect";
import { DocsHostLive } from "../cli/host/docs-host.ts";
import { ScriptsHostLive } from "../cli/host/scripts-host.ts";
import { DestinationLive } from "../platform/filesystem/destination-observation.ts";
import { StateStoreLive } from "../platform/state/state.ts";

/**
 * The layers that run on any file system Effect can reach: Tack state, destination observation and
 * the hosts the extensions ask. They need `FileSystem`, `Path` and `Crypto`.
 */
export const PortableLive = Layer.mergeAll(
  StateStoreLive,
  DestinationLive,
  DocsHostLive,
  ScriptsHostLive,
);
