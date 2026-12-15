import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReaderEngineRpcs, ReaderEngineStartError, type ReviewSaved } from "@tackup/definitions";
import { Deferred, Effect, Queue, Stream } from "effect";
import { RpcClient } from "effect/rpc";
import { buildCacheOf, removeHalfWrittenCache } from "./corpus/store.ts";
import { engineClientProtocol } from "./engine-channel.ts";
import { readerProcesses } from "./host.ts";
import { readerEntry } from "./reader-files.ts";
import type { ReaderProjectInput } from "./types.ts";

/**
 * The engine the reader starts, as a script the running JavaScript runtime executes, and how long
 * it may take to build and serve the project, in milliseconds. Tests replace both, to start a
 * scripted engine that serves the same contract.
 */
export const readerEngine = {
  entry: readerEntry("engine"),
  deadline: 60_000,
};

/** One reader session's request. */
export type ReaderOptions = {
  readonly input: ReaderProjectInput;
  /** The Tack release stamp the reader shows; the reader package cannot read the CLI's own. */
  readonly version?: string;
  /**
   * A directory this session holds alone, such as one its caller locked for the project. The engine
   * writes its generated modules in `generated`, removed once the engine has ended, and keeps
   * Rspack's store and the page stamps in `build`, so the next session at the same path reuses them
   * while the key holds (see `claimBuildCache`). Rspack keys its store on absolute paths, so only a
   * stable directory lets it hit. Without one, the session builds in a private temporary folder,
   * from a cold cache.
   */
  readonly cacheDirectory?: string;
  /** The project's review folder, where the reader saves the reviews it is sent; absent, none. */
  readonly reviewDirectory?: string;
  /** The port to serve on; 0 lets the engine choose one. Defaults to 4173. */
  readonly port?: number;
  /** Whether to open the URL in the operator's browser once the reader is ready. */
  readonly open?: boolean;
  /** The path of the page the browser opens instead of the index, such as `/docs/ID/NAME/PAGE`. */
  readonly openPath?: string;
  /** Where the engine's output and its own log lines go; defaults to stderr. */
  readonly diagnostic?: (message: string) => void;
};

/**
 * A started reader: its URL, and an effect that fails once the engine stops on its own. Closing the
 * scope the session was started in ends the engine, then removes its generated folder.
 */
export type ReaderSession = {
  readonly url: string;
  readonly closed: Effect.Effect<never, ReaderEngineStartError>;
  /** Each review batch the reader saved, from the session's start on. */
  readonly reviews: Stream.Stream<ReviewSaved>;
};

/**
 * Where one session builds: its generated folder, removed once the engine has ended, and its build
 * folder.
 */
type BuildDirectories = { readonly generated: string; readonly buildCache: string };

const engineFailure = (message: string) => new ReaderEngineStartError({ kind: "engine", message });

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Prepares an empty generated folder in the session's cache directory, or a private temporary one
 * that also holds its build cache. When the scope closes it removes the generated folder, and from a
 * build cache that stays, what an engine killed in mid-write left half written.
 */
const buildDirectories = (
  cacheDirectory: string | undefined,
  diagnostic: (message: string) => void,
) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async (): Promise<BuildDirectories> => {
        if (cacheDirectory === undefined) {
          const generated = await mkdtemp(join(tmpdir(), "tack-reader-generated-"));
          return { generated, buildCache: buildCacheOf(generated) };
        }
        const generated = join(cacheDirectory, "generated");
        // A session that could not clean up leaves its generated folder, whose modules are stale.
        await rm(generated, { recursive: true, force: true });
        await mkdir(generated, { recursive: true });
        return { generated, buildCache: buildCacheOf(cacheDirectory) };
      },
      catch: (error) =>
        engineFailure(`Could not prepare the reader's generated folder: ${messageOf(error)}`),
    }),
    ({ generated, buildCache }) =>
      Effect.promise(async () => {
        await rm(generated, { recursive: true, force: true }).catch((error: unknown) => {
          diagnostic(
            `Could not remove the reader's generated folder ${generated}: ${messageOf(error)}\n`,
          );
        });
        await removeHalfWrittenCache(buildCache).catch((error: unknown) => {
          diagnostic(
            `Could not remove half-written files from the reader cache ${buildCache}: ${messageOf(error)}\n`,
          );
        });
      }),
  );

/** Resolves once `child` has exited, with its exit code, or 128 for a signal. */
const exitOf = (child: ChildProcess) =>
  child.exitCode !== null || child.signalCode !== null
    ? Effect.succeed(child.exitCode ?? 128)
    : Effect.callback<number>((resume) => {
        const onExit = (code: number | null) => resume(Effect.succeed(code ?? 128));
        child.once("exit", onExit);
        return Effect.sync(() => child.off("exit", onExit));
      });

/**
 * Starts the engine in its own process, forwarding its output to `diagnostic`. Closing the scope
 * ends it: SIGTERM, then SIGKILL if it has not exited within five seconds.
 */
const engineProcess = (
  options: ReaderOptions,
  directories: BuildDirectories,
  diagnostic: (message: string) => void,
) =>
  Effect.acquireRelease(
    Effect.try({
      try: () => {
        const child = spawn(process.execPath, [readerEngine.entry], {
          cwd: options.input.project.root,
          stdio: ["ignore", "pipe", "pipe", "ipc"],
          serialization: "json",
        });
        const forward = (chunk: Buffer) => diagnostic(chunk.toString());
        child.stdout?.on("data", forward);
        child.stderr?.on("data", forward);
        // A spawn failure reaches the session through the channel, as an exit before readiness.
        child.on("error", (error) => diagnostic(`${messageOf(error)}\n`));
        return { child, directories };
      },
      catch: (error) => engineFailure(`Could not start the reader engine: ${messageOf(error)}`),
    }),
    ({ child }) =>
      Effect.gen(function* () {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
        yield* exitOf(child).pipe(
          Effect.timeout("5 seconds"),
          Effect.catch(() =>
            Effect.sync(() => child.kill("SIGKILL")).pipe(Effect.andThen(exitOf(child))),
          ),
        );
      }),
  );

/** Opens `url` in the operator's browser, or says to open it when that is not possible. */
const openBrowser = (url: string, diagnostic: (message: string) => void) =>
  Effect.sync(() => {
    const command =
      process.platform === "darwin"
        ? (["open", url] as const)
        : process.platform === "win32"
          ? (["cmd", "/c", "start", "", url] as const)
          : (["xdg-open", url] as const);
    try {
      const browser = readerProcesses.spawn({
        cmd: command,
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
      });
      void browser.exited.then((code) => {
        if (code !== 0) diagnostic(`Open ${url} in your browser.\n`);
      });
    } catch {
      diagnostic(`Open ${url} in your browser.\n`);
    }
  });

/**
 * Starts one isolated reader engine process with logs separated from Tack's public stdout, and asks
 * it through `ReaderEngineRpcs` to serve the project. The engine loads the corpus itself and
 * reports a corpus it cannot serve as `ReaderEngineStartError`. Closing the scope ends the engine,
 * then removes its generated folder.
 */
export const startReader = Effect.fn("reader.startReader")(function* (options: ReaderOptions) {
  const diagnostic = options.diagnostic ?? ((message) => process.stderr.write(message));
  // The generated folder is released after the engine: the engine can stop without its own cleanup
  // (a crash, or the SIGKILL of a slow stop), so the folder goes once the engine has exited.
  const directories = yield* buildDirectories(options.cacheDirectory, diagnostic);
  const { child } = yield* engineProcess(options, directories, diagnostic);
  const stopped = yield* Deferred.make<number>();
  yield* exitOf(child).pipe(
    Effect.flatMap((code) => Deferred.succeed(stopped, code)),
    Effect.forkScoped,
  );
  // The protocol lives as long as the session: its listeners go when the scope closes.
  const protocol = yield* engineClientProtocol(child);
  const client = yield* RpcClient.make(ReaderEngineRpcs).pipe(
    Effect.provideService(RpcClient.Protocol, protocol),
  );
  // The engine's own log lines arrive until it ends; a closed channel only ends the stream.
  yield* client.Diagnostics().pipe(
    Stream.runForEach((line) => Effect.sync(() => diagnostic(`${line}\n`))),
    Effect.ignore,
    Effect.forkScoped,
  );
  // Reviews are taken from the start, so none saved before the caller reads them is lost.
  const reviews = yield* Queue.unbounded<ReviewSaved>();
  yield* client.Reviews().pipe(
    Stream.runForEach((saved) => Queue.offer(reviews, saved)),
    Effect.ignore,
    Effect.forkScoped,
  );
  const { url } = yield* client
    .Start({
      input: options.input,
      port: options.port ?? 4173,
      ...directories,
      ...(options.version === undefined ? {} : { version: options.version }),
      ...(options.reviewDirectory === undefined ? {} : { reviews: options.reviewDirectory }),
    })
    .pipe(
      Effect.catchTag("RpcClientError", (error) => Effect.fail(engineFailure(error.message))),
      Effect.timeoutOrElse({
        duration: readerEngine.deadline,
        orElse: () =>
          Effect.fail(
            engineFailure(
              `Reader engine did not become ready within ${readerEngine.deadline / 1000} seconds.`,
            ),
          ),
      }),
    );
  if (options.open !== false) yield* openBrowser(`${url}${options.openPath ?? ""}`, diagnostic);
  return {
    url,
    closed: Deferred.await(stopped).pipe(
      Effect.flatMap((code) => Effect.fail(engineFailure(`Reader engine stopped (exit ${code}).`))),
    ),
    reviews: Stream.fromQueue(reviews),
  } satisfies ReaderSession;
});
