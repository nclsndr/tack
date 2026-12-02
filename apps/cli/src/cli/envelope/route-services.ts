import type { DocsHost, ScriptsHost } from "@tackup/definitions";
import type { FileSystem, Path, Scope, Stdio } from "effect";
import type { Command } from "effect/cli";
import type { SecureRandom } from "effect/crypto";
import type { BundleScanner } from "../../services/bundle-scanner.ts";
import type { Compression } from "../../services/compression.ts";
import type { Destination } from "../../services/destination.ts";
import type { ExtensionModules } from "../../services/extension-modules.ts";
import type { Source } from "../../features/sources/source.ts";
import type {
  ExecutionWorker,
  RunHistory,
} from "@tackup/extension-scripts/services/execution-platform";
import type { Git } from "../../services/git.ts";
import type { ImportRemote } from "../../services/import-remote.ts";
import type { Installation } from "../../services/installation.ts";
import type { Reader } from "@tackup/extension-docs/services/reader";
import type { ReaderCorpus } from "@tackup/extension-docs/services/reader-corpus";
import type { StateStore } from "../../services/state-store.ts";

/** The services a route may use; the composition root provides them all. */
export type RouteServices =
  | BundleScanner
  | Command.Environment
  | Compression
  | Destination
  | ExtensionModules
  | DocsHost
  | ScriptsHost
  | ExecutionWorker
  | FileSystem.FileSystem
  | Git
  | ImportRemote
  | Installation
  | Path.Path
  | Reader
  | ReaderCorpus
  | RunHistory
  | SecureRandom.SecureRandom
  | Scope.Scope
  | Source
  | StateStore
  | Stdio.Stdio;
