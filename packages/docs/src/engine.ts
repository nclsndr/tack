/**
 * The docs reader engine: a process of its own that serves `ReaderEngineRpcs` on its IPC channel.
 * `Start` builds the project with Rspress and serves it; saves under the project's roots rebuild it,
 * reported by a watcher process (see `watcher.ts`). The engine's own log lines go to `Diagnostics`.
 */
import { mkdir, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { createServer } from "node:net";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { dev } from "@rspress/core";
import type { PostCSSLoaderOptions, RsbuildPluginAPI } from "@rsbuild/core";
import tailwindcss from "@tailwindcss/postcss";
import { ReaderEngineRpcs, ReaderEngineStartError, type ReviewSaved } from "@tackup/definitions";
import { Cause, Effect, Exit, Latch, Layer, PubSub, Queue, Schema, Scope, Stream } from "effect";
import { RpcServer } from "effect/rpc";
import { engineRunnerPlatform } from "./engine-channel.ts";
import { readerProcesses } from "./host.ts";
import { readerEntry, readerFile } from "./reader-files.ts";

// The docs package build names its prebuilt browser copy of Effect, relative to the reader's files.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_READER_EFFECT__: string | undefined;
import { isolateReaderStylesheet } from "./postcss.ts";
import { loadProjectCorpus } from "./project-corpus.ts";
import { remarkSourceBlocks, sourceBlocksDigest } from "./source.ts";
import { readerRoutes } from "./routes.ts";
import { readerBoot } from "./boot.ts";
import { readCheckout } from "./checkout.ts";
import { resourceIdentity } from "./resource.ts";
import { writePageProxies } from "./page-proxy.ts";
import { lucideIconsDirectory } from "./icons/catalog-builder.ts";
import { corpusIconNames, iconModuleSource } from "./icons/collect.ts";
import type { ReaderDocument } from "./types.ts";
import { ReaderConfigurationError } from "./config.ts";
import { ReaderPortInUseError, readerStartupError } from "./startup-error.ts";
import { answeredCount } from "./review-store.ts";

// Coverage skip: this module only runs as the reader engine process, which the reader's server
// tests start; the coverage of the test process does not see it.
/* v8 ignore start -- @preserve */

/** What the watcher reports to the engine: it watches, a path changed, or a root cannot be watched. */
const WatcherMessageSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("watching") }),
  Schema.Struct({ type: Schema.Literal("change"), path: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("unavailable"),
    root: Schema.String,
    message: Schema.String,
  }),
]);

/** One message of the watcher. */
export type WatcherMessage = typeof WatcherMessageSchema.Type;

const runtime = readerFile("runtime.tsx");
const stylesheet = readerFile("reader.css");
const readerTailwind = tailwindcss();

/** Hands a dev-server request to the reader API as a standard request, streaming any body. */
function apiRequest(req: IncomingMessage, url: string): Request {
  const headers = new Headers(
    Object.entries(req.headers).flatMap(([name, value]) =>
      value === undefined
        ? []
        : (Array.isArray(value) ? value : [value]).map((item) => [name, item]),
    ),
  );
  const method = req.method ?? "GET";
  return new Request(new URL(req.url ?? "/", url), {
    method,
    headers,
    ...(method === "GET" || method === "HEAD" ? {} : { body: bodyStream(req), duplex: "half" }),
  });
}
/** Streams a request body on demand, so the reader API can stop reading an oversized request. */
function bodyStream(req: IncomingMessage): ReadableStream<Uint8Array> {
  const chunks: AsyncIterator<Buffer> = req[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done === true) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await chunks.return?.();
    },
  });
}

/** The port to serve on: the one asked for, or a free one for 0. */
const portFor = (requested: number) =>
  requested !== 0
    ? Effect.succeed(requested)
    : Effect.callback<number, Error>((resume) => {
        const reservation = createServer();
        reservation.on("error", (error) => resume(Effect.fail(error)));
        reservation.listen(0, "127.0.0.1", () => {
          const address = reservation.address();
          const port = address !== null && typeof address !== "string" ? address.port : 0;
          reservation.close(() => resume(Effect.succeed(port)));
        });
      });

/**
 * One served project: the dev server and the corpus it serves, rebuilt by `restart`. `log` writes
 * one of the engine's own log lines, and `reviewed` reports each review batch the reader saved.
 */
function startSite(
  options: {
    readonly input: import("./types.ts").ReaderProjectInput;
    readonly theme: string;
    readonly buildCache: string;
    readonly version?: string;
    readonly reviews?: string;
  },
  url: string,
  port: number,
  log: (line: string) => void,
  reviewed: (saved: ReviewSaved) => void,
) {
  const token = randomUUID();
  const theme = options.theme;
  const checkout = () => readCheckout(options.input.project.root);
  const routes = readerRoutes({
    token,
    load: () => loadProjectCorpus(options.input),
    checkout,
    ...(options.reviews === undefined
      ? {}
      : {
          reviews: {
            directory: options.reviews,
            project: options.input.project,
            saved: (batch) =>
              reviewed({
                batch: batch.id,
                page: batch.page.path,
                comments: batch.comments.length,
                answers: answeredCount(batch),
              }),
          },
        }),
  });
  const engineOptions = { host: "127.0.0.1", port, strictPort: true, printUrls: false };
  let server: Awaited<ReturnType<typeof dev>> | undefined;
  let documents: ReaderDocument[] = [];
  let generation = randomUUID();
  /** Loads the corpus, writes the theme and serves it until the dev server has compiled once. */
  async function start() {
    const corpus = await loadProjectCorpus(options.input);
    documents = corpus.documents;
    generation = randomUUID();
    const loadedResources = corpus.resources.filter((resource) => resource.config !== undefined);
    const customizationLoaders = loadedResources
      .map((resource) => {
        const module = (path: string | undefined) =>
          path === undefined ? "Promise.resolve({})" : `import(${JSON.stringify(path)})`;
        return `${JSON.stringify(resourceIdentity(resource.resource))}:async()=>{const [navigation,layouts,components]=await Promise.all([${module(resource.config?.navigation.module)},${module(resource.config?.layouts.module)},${module(resource.config?.components.module)}]);return {Navigation:navigation.Navigation??navigation.default,layouts:layouts.layouts??layouts.default,components:components.components??components.default};}`;
      })
      .join(",");
    const themeSource = `
export * from ${JSON.stringify(import.meta.resolve("@rspress/core/theme-original"))};
import { useEffect, useState } from "react";
import { ReaderLayout } from ${JSON.stringify(runtime)};
import { icons } from "./icons.tsx";

const loaders = { ${customizationLoaders} };

export function Layout() {
  const [customization, setCustomization] = useState({
    customizations: {},
    pendingResources: Object.keys(loaders),
    resourceErrors: {},
  });

  useEffect(() => {
    let mounted = true;
    void Promise.all(
      Object.entries(loaders).map(async ([resource, load]) => {
        try {
          const value = await load();
          if (mounted === true) {
            setCustomization((previous) => ({
              ...previous,
              customizations: { ...previous.customizations, [resource]: value },
              pendingResources: previous.pendingResources.filter((key) => key !== resource),
            }));
          }
        } catch (error) {
          if (mounted === true) {
            setCustomization((previous) => ({
              ...previous,
              pendingResources: previous.pendingResources.filter((key) => key !== resource),
              resourceErrors: {
                ...previous.resourceErrors,
                [resource]: error instanceof Error ? error.message : String(error),
              },
            }));
          }
        }
      }),
    );
    return () => {
      mounted = false;
    };
  }, []);

  return <ReaderLayout customization={customization} icons={icons} />;
}
`;
    await mkdir(theme, { recursive: true });
    await writeFile(join(theme, "index.tsx"), themeSource);
    // Only the docs icons this corpus names are bundled, each from its own Lucide module.
    await writeFile(
      join(theme, "icons.tsx"),
      iconModuleSource(await corpusIconNames(corpus), lucideIconsDirectory()),
    );
    const compiled = Promise.withResolvers<void>();
    const boot = readerBoot({
      input: options.input,
      corpus,
      generation,
      token,
      checkout: await checkout(),
      version: options.version,
      reviews: options.reviews !== undefined,
    });
    server = await dev({
      docDirectory: options.input.project.root,
      config: {
        root: options.input.project.root,
        title: "Tack reader",
        themeDir: theme,
        globalStyles: stylesheet,
        ssg: false,
        // The reader is a local dev server: no llms.txt, Markdown twins or browser WebMCP tools.
        llms: false,
        webMcp: false,
        themeConfig: { nav: [], sidebar: {} },
        search: { mode: "local" },
        mediumZoom: false,
        route: { extensions: [], cleanUrls: true, excludeConvention: [] },
        plugins: [
          {
            name: "tack-explicit-pages",
            addPages: () => writePageProxies(join(theme, "pages"), documents),
          },
        ],
        markdown: {
          remarkPlugins: [
            [
              remarkSourceBlocks,
              {
                worktree: (path: string) =>
                  documents.find((document) => document.path === path)?.resource?.sourcePath ??
                  options.input.resources.find((resource) => {
                    const withinSource = relative(resource.sourcePath, path);
                    return (
                      withinSource !== ".." &&
                      !withinSource.startsWith(`..${sep}`) &&
                      !isAbsolute(withinSource)
                    );
                  })?.sourcePath ??
                  options.input.project.root,
                pages: documents.map(({ path, route }) => ({ path, route })),
              },
            ],
          ],
          link: { checkDeadLinks: false },
          image: { checkDeadImages: false },
        },
        builderConfig: {
          // Compilation depends on the source plugin implementation and the files its blocks draw on
          // beyond each page; Rspack tracks the pages themselves, so an edit to a page keeps the cache.
          performance: {
            buildCache: {
              cacheDirectory: options.buildCache,
              buildDependencies: [fileURLToPath(import.meta.url), readerFile("source.ts")],
              cacheDigest: [await sourceBlocksDigest(documents)],
            },
          },
          source: { define: { tackReaderBoot: JSON.stringify(boot) } },
          tools: {
            // Rsbuild loads the PostCSS config of the worktree, which is the Rspress root, and merges
            // it into every stylesheet. The function form keeps the PostCSS loader in place; the chain
            // then hands reader.css to Tailwind alone, after Rsbuild has finished that merge.
            postcss: (loaderOptions) => {
              loaderOptions.postcssOptions = () => ({});
            },
            bundlerChain: (chain, { CHAIN_ID }) => {
              chain.module
                .rule(CHAIN_ID.RULE.CSS)
                .oneOf(CHAIN_ID.ONE_OF.CSS_MAIN)
                .use(CHAIN_ID.USE.POSTCSS)
                .tap((loaderOptions) => {
                  if (typeof loaderOptions === "string") return loaderOptions;
                  const worktree: PostCSSLoaderOptions["postcssOptions"] =
                    loaderOptions["postcssOptions"];
                  return {
                    ...loaderOptions,
                    postcssOptions: isolateReaderStylesheet(worktree, stylesheet, [readerTailwind]),
                  };
                });
            },
          },
          resolve: {
            alias: {
              "@tackup/reader": readerFile("visuals.tsx"),
              // The docs package installs no `effect`: its pages take the prebuilt copy it ships.
              ...(typeof __TACK_READER_EFFECT__ === "string"
                ? { effect$: readerFile(__TACK_READER_EFFECT__) }
                : {}),
            },
          },
          server: {
            ...engineOptions,
            setup({ server: instance }) {
              instance.middlewares.use((req, res, next) => {
                if (req.url?.startsWith("/__tack/") !== true) {
                  next();
                  return;
                }
                void (async () => {
                  const response = await routes.handle(apiRequest(req, url));
                  res.statusCode = response.status;
                  response.headers.forEach((value, name) => res.setHeader(name, value));
                  res.end(Buffer.from(await response.arrayBuffer()));
                })().catch(next);
              });
            },
          },
          dev: { lazyCompilation: false, hmr: false, liveReload: false, cliShortcuts: false },
          plugins: [
            {
              name: "tack-readiness",
              setup(api: RsbuildPluginAPI) {
                api.onAfterDevCompile(({ stats }) => {
                  if (stats.hasErrors() === true)
                    compiled.reject(new Error(stats.toString({ all: false, errors: true })));
                  else compiled.resolve();
                });
              },
            },
          ],
        },
      },
    });
    await compiled.promise;
    routes.publish(corpus, generation);
  }

  /** Rebuilds after a save; a failure is shown in the browser and logged, and the next save retries. */
  async function restart() {
    try {
      await loadProjectCorpus(options.input);
      await server?.close();
      server = undefined;
      await start();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      routes.fail(message);
      log(message);
    }
  }
  /** Whether a saved path is part of what the reader serves: a resource, or a file a block draws on. */
  function relevant(path: string) {
    const relativePath = relative(options.input.project.root, path).split(sep).join("/");
    if (
      relativePath
        .split("/")
        .some((part) => ["node_modules", ".git", ".cache", ".effect-source"].includes(part)) ===
      true
    )
      return false;
    return (
      options.input.resources.some((resource) => {
        const rel = relative(resource.sourcePath, path);
        return rel.startsWith("..") === false && isAbsolute(rel) === false;
      }) ||
      documents.some((document) =>
        document.blocks.some((block) =>
          [...block.contributors, ...(block.implementations ?? [])].some(
            (reference) => reference.path === path,
          ),
        ),
      )
    );
  }
  return { start, restart, relevant, close: async () => server?.close() };
}

/**
 * Watches every root from a separate process, which the dev server's own watchers cannot disturb
 * (see `watcher.ts`), and offers each saved path to `changes`. Succeeds once saves are reported, or
 * once the watcher has stopped; closing the scope ends the watcher.
 */
const watchRoots = (
  roots: ReadonlyArray<string>,
  sentinel: string,
  changes: Queue.Queue<string>,
  log: (line: string) => void,
) =>
  Effect.gen(function* () {
    const watching = yield* Latch.make(false);
    const stopping = { value: false };
    const watcher = yield* Effect.acquireRelease(
      Effect.sync(() =>
        readerProcesses.spawn({
          cmd: [
            process.execPath,
            readerEntry("watcher"),
            JSON.stringify({ roots: [...new Set(roots)], sentinel }),
          ],
          env: process.env,
          stdin: "ignore",
          stdout: "inherit",
          stderr: "inherit",
          ipc(raw) {
            const decoded = Schema.decodeUnknownOption(WatcherMessageSchema)(raw);
            if (decoded._tag === "None") return;
            const message = decoded.value;
            if (message.type === "watching") watching.openUnsafe();
            else if (message.type === "unavailable")
              log(`Reader watcher for ${message.root} is unavailable: ${message.message}`);
            else Queue.offerUnsafe(changes, message.path);
          },
        }),
      ),
      (process_) =>
        Effect.promise(async () => {
          stopping.value = true;
          process_.kill();
          await process_.exited;
        }),
    );
    void watcher.exited.then((code) => {
      if (stopping.value === false)
        log(`Reader watcher stopped (exit ${code}); saved changes no longer reload.`);
      watching.openUnsafe();
    });
    yield* watching.await;
  });

/** The typed refusal of a start, with the failure itself logged when it is not one of the known kinds. */
const startError = (error: unknown, port: number, log: (line: string) => void) => {
  const failure = readerStartupError(error, port);
  if (failure instanceof ReaderPortInUseError)
    return new ReaderEngineStartError({ kind: "port-in-use", message: failure.message, port });
  if (failure instanceof ReaderConfigurationError)
    return new ReaderEngineStartError({ kind: "configuration", message: failure.message });
  log(failure instanceof Error ? (failure.stack ?? failure.message) : String(failure));
  return new ReaderEngineStartError({
    kind: "engine",
    message: failure instanceof Error ? failure.message : String(failure),
  });
};

/** The engine's handlers: one site per engine, started by `Start` and kept until the engine ends. */
const handlers = ReaderEngineRpcs.toLayer(
  Effect.gen(function* () {
    const engineScope = yield* Effect.scope;
    const diagnostics = yield* PubSub.unbounded<string>({ replay: 64 });
    const log = (line: string) => {
      PubSub.publishUnsafe(diagnostics, line);
    };
    const reviews = yield* PubSub.unbounded<ReviewSaved>({ replay: 64 });
    return {
      Diagnostics: () => Stream.fromPubSub(diagnostics),
      Reviews: () => Stream.fromPubSub(reviews),
      Start: (request) =>
        Effect.gen(function* () {
          const port = yield* portFor(request.port).pipe(
            Effect.mapError((error) => startError(error, request.port, log)),
          );
          const url = `http://127.0.0.1:${port}`;
          const site = startSite(request, url, port, log, (saved) => {
            PubSub.publishUnsafe(reviews, saved);
          });
          // The site lives until the engine ends, beyond this request; a failed start closes it.
          const scope = yield* Scope.fork(engineScope);
          const changes = yield* Queue.unbounded<string>();
          return yield* Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.promise(() => site.close()));
            // Saves are watched before the first corpus load, so one made while the reader builds
            // still reaches a rebuild: it runs once the reader is ready.
            yield* watchRoots(
              [
                request.input.project.root,
                ...request.input.resources.map((resource) => resource.sourcePath),
              ],
              join(request.theme, "watching"),
              changes,
              log,
            );
            yield* Effect.tryPromise({ try: () => site.start(), catch: (error) => error });
            // Each burst of saves rebuilds once, 150 ms after the last; a save during a rebuild
            // waits for it, then rebuilds again.
            yield* Stream.fromQueue(changes).pipe(
              Stream.filter((path) => site.relevant(path)),
              Stream.debounce("150 millis"),
              Stream.runForEach(() => Effect.promise(() => site.restart())),
              Effect.forkIn(scope),
            );
            return { url };
          }).pipe(
            Scope.provide(scope),
            Effect.onError(() => Scope.close(scope, Exit.void)),
            Effect.mapError((error) => startError(error, port, log)),
          );
        }),
    };
  }),
);

/** Serves `ReaderEngineRpcs` on this process's IPC channel until the parent ends it. */
const engine = RpcServer.layer(ReaderEngineRpcs).pipe(
  Layer.provide(handlers),
  Layer.provide(RpcServer.layerProtocolWorkerRunner),
  Layer.provide(engineRunnerPlatform),
);

const main = Effect.runFork(Layer.launch(engine));
const stop = () => main.interruptUnsafe();
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
process.once("disconnect", stop);
main.addObserver((exit) => {
  if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) === false)
    console.error(Cause.pretty(exit.cause));
  process.exit(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) === false ? 1 : 0);
});
/* v8 ignore stop -- @preserve */
