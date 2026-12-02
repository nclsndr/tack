import { Layer } from "effect";
import { SourceLive } from "../features/sources/source-live.ts";
import { GitLive } from "../platform/git/git.ts";
import { ImportRemoteLive } from "../platform/git/import-remote.ts";
import { BundleScannerLive } from "../platform/bundles/bundle-scanner.ts";
import { CompressionLive } from "../platform/compression/compression.ts";
import { InstallationLive } from "../platform/installation/installation.ts";
import { ReaderCorpusLive, readerLayer } from "@tackup/extension-docs/platform";
import { currentVersionReport } from "../version.ts";
import { ExecutionPlatformLive } from "./execution-platform.ts";
import { TerminalContextLive } from "../cli/human/terminal-context.ts";
import { PortableLive } from "./portable-layer.ts";
import { PlatformServicesLive } from "./platform-services.ts";

/** The complete production dependency graph for the Tack CLI: the portable core over Node. */
export const ApplicationLive = Layer.mergeAll(
  PortableLive,
  GitLive,
  ImportRemoteLive,
  InstallationLive,
  CompressionLive,
  BundleScannerLive,
  SourceLive,
  TerminalContextLive,
).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      readerLayer(currentVersionReport().stamp),
      ReaderCorpusLive,
      ExecutionPlatformLive,
    ),
  ),
  Layer.provideMerge(PlatformServicesLive),
);
