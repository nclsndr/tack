import { Effect, PlatformError, Terminal } from "effect";
import { ChildProcessSpawner } from "effect/process";
import {
  BundleScanner,
  Compression,
  defaultImportLimits,
  executionError,
  ExecutionWorker,
  FigureCheckError,
  ImportFetchError,
  ImportRemote,
  Installation,
  LockProcess,
  Reader,
  ReaderCorpus,
  ReaderSearchError,
  ReaderEngineStartError,
  RunHistory,
} from "@tackup/cli/core";

/** Why a capability is missing where Tack runs over a memory volume, such as the browser demo. */
export const unavailableMessage = (capability: string) =>
  `${capability} needs a real machine and is not available in this in-memory Tack.`;

/** The docs reader serves HTTP from a local process, which a memory volume cannot host. */
export const unavailableReader = {
  start: () =>
    Effect.fail(
      new ReaderEngineStartError({
        kind: "engine",
        message: unavailableMessage("The docs reader"),
      }),
    ),
} satisfies Reader["Service"];

/** Docs search and figure checks bundle the reader engine, which stays out of this build. */
export const unavailableReaderCorpus = {
  loadProject: () =>
    Effect.fail(
      new ReaderSearchError({ kind: "read", message: unavailableMessage("Docs search") }),
    ),
  checkFigures: () =>
    Effect.fail(
      new FigureCheckError({ kind: "read", message: unavailableMessage("Figure checks") }),
    ),
  // The figure check of the same docs already says that this build checks none of them.
  checkResource: () => Effect.succeed({ failedImports: [], importsChecked: true }),
} satisfies ReaderCorpus["Service"];

const importUnavailable = () =>
  Effect.fail(
    new ImportFetchError({
      code: "import-git-unavailable",
      message: unavailableMessage("Importing from a Git remote"),
    }),
  );

/** Imports fetch from Git remotes over the network. */
export const unavailableImportRemote = {
  limits: defaultImportLimits,
  probe: importUnavailable(),
  listRefs: importUnavailable,
  open: importUnavailable,
} satisfies ImportRemote["Service"];

const noScripts = () =>
  Effect.fail(
    executionError("worker", "worker_unavailable", unavailableMessage("Running scripts")),
  );

/** Scripts run in a separate worker process. */
export const unavailableExecutionWorker = {
  cancellation: () =>
    Effect.sync(() => {
      const controller = new AbortController();
      return { signal: controller.signal, onRepeatSignal: () => () => {}, close: () => {} };
    }),
  input: noScripts,
  packageReady: noScripts,
  worker: noScripts,
} satisfies ExecutionWorker["Service"];

/** Run history lives beside the worker on disk: it reads as empty and refuses new records. */
export const unavailableRunHistory = {
  createHistory: noScripts,
  finishHistory: noScripts,
  listHistory: () => Effect.succeed({ runs: [], issues: [] }),
  countHistory: () => Effect.succeed(0),
  showHistory: () => Effect.succeed(undefined),
  clearHistory: () => Effect.succeed(0),
} satisfies RunHistory["Service"];

/** Child processes, which only Git and scripts would start, do not exist in memory. */
export const unavailableSpawner = ChildProcessSpawner.make((command) =>
  Effect.fail(
    PlatformError.systemError({
      _tag: "NotFound",
      module: "ChildProcess",
      method: "spawn",
      description: unavailableMessage(
        `Starting ${command._tag === "StandardCommand" ? command.command : "a process"}`,
      ),
    }),
  ),
);

/**
 * A terminal that is never interactive: the host only opens the explorer on an interactive
 * terminal, so nothing reads keys from it. Reading a line ends at once, as on a closed input.
 */
export const nonInteractiveTerminal = Terminal.make({
  columns: Effect.succeed(80),
  rows: Effect.succeed(24),
  size: Effect.die(new Error(unavailableMessage("Watching the terminal size"))),
  readInput: Effect.die(new Error(unavailableMessage("Reading keys"))),
  readLine: Effect.fail(new Terminal.QuitError()),
  display: () => Effect.void,
});

/**
 * A browser install reads as an npm one, includes every extension's package as a release does, keeps
 * no built-ins copies and never crashes on purpose.
 */
export const browserInstallation = {
  kind: "npm",
  payloadPackage: () => Effect.succeed({ _tag: "included" }),
  crashPoint: () => Effect.void,
} satisfies Installation["Service"];

const noGzip = () => {
  throw new Error(unavailableMessage("Writing and reading profile bundles"));
};

/** Profile bundles are gzip archives written to disk; neither exists here. */
export const unavailableCompression = {
  gzip: noGzip,
  gunzip: noGzip,
} satisfies Compression["Service"];

/**
 * A browser has no runtime modules a bundle could import without a package, and the reference scan
 * would bundle JavaScript, HTML and MDX parsers the page never needs.
 */
export const unavailableBundleScanner = {
  builtinModules: [],
  references: () => {
    throw new Error(unavailableMessage("Scanning profile bundle references"));
  },
} satisfies BundleScanner["Service"];

/** The page is the only process: it owns every lock it publishes, and no other owner can die. */
export const pageLockProcess = {
  pid: 1,
  isGone: () => false,
} satisfies (typeof LockProcess)["Service"];
