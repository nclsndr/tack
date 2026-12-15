/**
 * The reader engine: a process of its own that serves `ReaderEngineRpcs` on its IPC channel, with
 * an Rsbuild app.
 *
 * The browser loads the app once. It fetches a slim corpus over HTTP, and each page is a module
 * compiled with Rspress's MDX loader, on first opening. The dev server never restarts: on a save
 * the watcher reloads the corpus and sends open readers the pages that changed over
 * server-sent events, and Rspack's hot updates replace the changed pages in place.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createRsbuild, type RsbuildConfig, type RsbuildPluginAPI } from "@rsbuild/core";
import { pluginReact } from "@rsbuild/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
import { ReaderEngineRpcs, type ReviewSaved } from "@tackup/definitions";
import { Cause, Effect, Exit, Layer, PubSub, Queue, Scope, Stream } from "effect";
import { RpcServer } from "effect/rpc";
import { readerBoot } from "./boot.ts";
import { readCheckout } from "./checkout.ts";
import { engineRunnerPlatform } from "./engine-channel.ts";
import { pagesModule, readerServes } from "./engine-pages.ts";
import { readerCacheKey } from "./corpus/cache-key.ts";
import { claimBuildCache, fileCorpusStore } from "./corpus/store.ts";
import { compileFailure, failureText } from "./failure.ts";
import { stampPlugin, writeChanged, writeStamps } from "./engine-stamps.ts";
import {
  apiRequest,
  guardUpgrades,
  portFor,
  startError,
  stopSignals,
  watchRoots,
  withoutSignalListeners,
} from "./engine-process.ts";
import { lucideIconsDirectory } from "./icons/catalog-builder.ts";
import { corpusIconNames, iconModuleSource } from "./icons/collect.ts";
import { isolateReaderStylesheet } from "./postcss.ts";
import { createCorpusLoader } from "./corpus/loader.ts";
import { loadProjectCorpus } from "./project-corpus.ts";
import { readerFile } from "./reader-files.ts";
import { answeredCount } from "./review-store.ts";
import { readerEndpoints } from "./protocol/endpoints.ts";
import { acceptsOrigin, fromThisMachine, readerRoutes } from "./routes.ts";
import type { ReaderBoot } from "./protocol/boot.ts";
import { readerMarkdown } from "./markdown.ts";
import { servesRoute } from "./model/page-route.ts";
import type { ReaderPage, ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";
import { appearanceScript } from "./app/appearance.ts";
import { bootDelta, largeDelta, sessionGeneration } from "./protocol/delta.ts";
import { writesSettled } from "./write-whole.ts";

// The docs package build names its prebuilt browser copy of Effect, relative to the reader's files.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_READER_EFFECT__: string | undefined;

// Coverage skip: this module only runs as the reader engine process.
/* v8 ignore start -- @preserve */

const stylesheet = readerFile("reader.css");
const readerTailwind = tailwindcss();
const resolved = (specifier: string) => fileURLToPath(import.meta.resolve(specifier));
/** Rspress's own MDX loader: the reader compiles pages with the website's pipeline, unchanged. */
const mdxLoader = resolved("@rspress/core/dist/node/mdx/loader.js");
const rspressStyles = resolved("@rspress/core/dist/theme/styles/index.js");
const rspressPreflight = resolved("@rspress/core/dist/theme/styles/preflight.css");
/**
 * The installed folder of a package, from its main entry: Node refuses `<name>/package.json` for a
 * package whose `exports` leave it out, as `@mdx-js/react`'s do.
 */
const packageDirectory = (name: string) => {
  const entry = resolved(name);
  const folder = `${sep}node_modules${sep}${name.split("/").join(sep)}${sep}`;
  return entry.slice(0, entry.lastIndexOf(folder) + folder.length - 1);
};
/** Open reader tabs a session serves live updates to; more are refused. */
const maxListeners = 32;

/** The entry: base styles, the reader's stylesheet, the page registry, then the shell. */
const indexModule = `import "./base.css";
import ${JSON.stringify(rspressStyles)};
import ${JSON.stringify(stylesheet)};
import { followAppearance } from ${JSON.stringify(readerFile("app/appearance.ts"))};
import "./pages.ts";
import { startReader } from ${JSON.stringify(readerFile("app/shell.tsx"))};

followAppearance();
void startReader();
`;

type SiteOptions = {
  readonly input: ReaderProjectInput;
  readonly generated: string;
  readonly buildCache: string;
  readonly version?: string;
  readonly reviews?: string;
};

/**
 * The Rsbuild configuration of the reader's dev server.
 * @param cacheKey - The reader cache's key, `readerCacheKey()`, which the build cache was claimed under.
 */
function rsbuildConfig(
  options: SiteOptions,
  state: { pages: ReaderPage[]; routes: { path: string; route: string }[] },
  cacheKey: string,
  server: RsbuildConfig["server"],
): RsbuildConfig {
  const sourceOptions = {
    sourceRoot: (path: string) =>
      state.pages.find((page) => page.path === path)?.resource?.sourcePath ??
      options.input.resources.find((resource) => {
        const withinSource = relative(resource.sourcePath, path);
        return (
          withinSource !== ".." && !withinSource.startsWith(`..${sep}`) && !isAbsolute(withinSource)
        );
      })?.sourcePath ??
      options.input.project.root,
    // `state.routes`, updated in place: each page compile reads the routes as they are then.
    pages: state.routes,
  };
  return {
    // The project is the root, as for Rspress: its tsconfig and PostCSS configuration apply to the
    // modules its sources import. Everything Rsbuild writes goes to the generated folder and the build cache.
    root: options.input.project.root,
    mode: "development",
    plugins: [
      pluginReact({ fastRefresh: false, swcReactOptions: { development: false } }),
      stampPlugin(options.buildCache),
    ],
    source: {
      entry: { index: join(options.generated, "index.tsx") },
      define: {
        // React's production build also in the dev server: hot updates are Rspack's and do not
        // need React's development build, which renders a large page several times slower.
        "process.env.NODE_ENV": JSON.stringify("production"),
      },
    },
    html: {
      title: "Tack reader",
      mountId: "root",
      // `followAppearance` before the first paint: no light flash on a dark system.
      tags: [
        {
          tag: "script",
          append: false,
          children: appearanceScript(),
        },
      ],
    },
    output: { distPath: { root: join(options.generated, "dist") }, cleanDistPath: true },
    resolve: {
      alias: {
        "@rspress/core/theme": readerFile("app/theme.ts"),
        "@tackup/docs": readerFile("visuals.tsx"),
        // Pages live outside the reader's package: they take its React and MDX provider.
        react: packageDirectory("react"),
        "react-dom": packageDirectory("react-dom"),
        "@mdx-js/react": packageDirectory("@mdx-js/react"),
        // The docs package installs no `effect`: its pages take the prebuilt copy it ships.
        ...(typeof __TACK_READER_EFFECT__ === "string"
          ? { effect$: readerFile(__TACK_READER_EFFECT__) }
          : {}),
      },
    },
    // The reader cache's one key versions Rspack's store too. No digest of the page list: each page
    // depends on its own stamp (see `stampOf`), so an added or removed page compiles the pages it
    // changes and the cache keeps every other one.
    performance: {
      buildCache: {
        cacheDirectory: join(options.buildCache, "reader"),
        cacheDigest: [cacheKey],
      },
    },
    tools: {
      // The `process.env.NODE_ENV` above is the one definition; Rspack would add a second.
      rspack: (rspackConfig) => {
        rspackConfig.optimization = { ...rspackConfig.optimization, nodeEnv: false };
      },
      // As Rspress compiles pages: type-only imports in authored modules are not kept.
      swc: { jsc: { transform: { verbatimModuleSyntax: false } } },
      // Tailwind compiles reader.css alone; every other stylesheet keeps the project's PostCSS.
      postcss: (loaderOptions) => {
        loaderOptions.postcssOptions = isolateReaderStylesheet(
          loaderOptions.postcssOptions,
          stylesheet,
          [readerTailwind],
        );
      },
      bundlerChain: (chain, { CHAIN_ID }) => {
        const scripts = chain.module.rule(CHAIN_ID.RULE.JS).oneOfs.get(CHAIN_ID.ONE_OF.JS_MAIN);
        const swc = scripts.use(CHAIN_ID.USE.SWC).get("options");
        chain.module
          .rule("mdx")
          .test(/\.mdx?$/)
          // As Rspress's own rule: a page resolves its imports as a script does.
          .resolve.merge({
            conditionNames: scripts.resolve.conditionNames.values(),
            mainFields: scripts.resolve.mainFields.values(),
          })
          .end()
          .oneOf("mdx")
          .type("javascript/auto")
          .use("builtin:swc-loader")
          .loader("builtin:swc-loader")
          .options(swc)
          .end()
          .use("mdx-loader")
          .loader(mdxLoader)
          .options({
            // Rspress's loader keeps one compile per file for a second compiler when
            // NODE_ENV is production; this one compiler would get every other edit stale.
            config: { markdown: { ...readerMarkdown(sourceOptions), crossCompilerCache: false } },
            docDirectory: options.input.project.root,
          });
        chain.resolve.extensions.prepend(".md").prepend(".mdx");
      },
    },
    dev: {
      hmr: true,
      liveReload: false,
      // A page compiles when it is first opened, not every page at launch: the reader is ready in
      // about two seconds whatever the corpus size, and one broken page does not stop the launch.
      lazyCompilation: { imports: true, entries: false },
      cliShortcuts: false,
      // A deleted page fails the build until the corpus drops it; the reader shows source errors.
      client: { overlay: false },
    },
    ...(server === undefined ? {} : { server }),
  };
}

/** One served project: a dev server that stays up, and the corpus it serves, reloaded on saves. */
function startSite(
  options: SiteOptions,
  url: string,
  port: number,
  log: (line: string) => void,
  reviewed: (saved: ReviewSaved) => void,
) {
  const token = randomUUID();
  const session = randomUUID();
  // One loader for the session: start, each refresh and each API load reuse what is unchanged. Its
  // store keeps each page's facts in the build cache, so the next session starts from them; the
  // first load reads it, after `start` has claimed the build cache.
  const store = fileCorpusStore(options.buildCache);
  const loader = createCorpusLoader({
    store,
    ...(process.env["TACK_READER_VERIFY"] === "1" ? { verify: (message) => log(message) } : {}),
  });
  const loadCorpus = () => loadProjectCorpus(options.input, { loader });
  /** Writes what the loads changed now; a failed write only costs the next session a full load. */
  const keepCorpus = () =>
    store.flush().catch((error: unknown) => log(`Could not keep the corpus: ${String(error)}`));
  const checkout = () => readCheckout(options.input.project.root);
  const routes = readerRoutes({
    token,
    load: loadCorpus,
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
  const state = {
    pages: [] as ReaderPage[],
    routes: [] as { path: string; route: string }[],
  };
  let boot: ReaderBoot | undefined;
  /** The generation `boot` was published under, kept so a good compile republishes it as is. */
  let published = "";
  /** The stamp last written for each page. */
  const stamps = new Map<string, string>();
  /** Whether the last corpus load failed; the status shows it until a load succeeds. */
  let corpusFailed = false;
  let close: (() => Promise<void>) | undefined;
  const listeners = new Set<ServerResponse>();
  // A comment line now and then keeps idle connections open through proxies and sleep.
  const heartbeat = setInterval(
    () => listeners.forEach((response) => response.write(": \n\n")),
    25_000,
  );
  const compileErrors: { timer?: ReturnType<typeof setTimeout>; shown: boolean } = {
    shown: false,
  };

  /**
   * Reports a compile after the first one to the reader's status: an error shows as the source
   * error, and the next good compile clears it. A deleted page fails one compile until `pages.ts`
   * drops it, a few tens of milliseconds, so an error shows only when no good compile follows it.
   */
  function compiledAgain(error: string | undefined) {
    clearTimeout(compileErrors.timer);
    if (error !== undefined) {
      compileErrors.timer = setTimeout(() => {
        compileErrors.shown = true;
        routes.fail(error);
        log(error);
      }, 300);
      return;
    }
    // A good compile clears a compile error, never a corpus load error the next save may clear.
    if (compileErrors.shown === true && boot !== undefined && corpusFailed === false) {
      compileErrors.shown = false;
      routes.publish(boot, published);
    }
  }

  /** Makes a loaded corpus the one served, and tells every open reader its revision. */
  async function serve(corpus: ReaderProjectCorpus) {
    state.pages = corpus.pages;
    state.routes.splice(
      0,
      state.routes.length,
      ...corpus.pages.map(({ path, route }) => ({ path, route })),
    );
    // Stamps first: a page `pages.ts` adds is compiled with its stamp in place.
    await writeStamps(
      options.buildCache,
      corpus.pages,
      stamps,
      (page) => loader.factsFor(page).links,
    );
    const icons = iconModuleSource(
      await corpusIconNames(corpus, (page) => loader.factsFor(page).icons),
      lucideIconsDirectory(),
    );
    await writeChanged(join(options.generated, "icons.tsx"), icons);
    await writeChanged(join(options.generated, "pages.ts"), pagesModule(corpus));
    const previous = boot;
    published = sessionGeneration(session, corpus);
    boot = readerBoot({
      input: options.input,
      corpus,
      generation: published,
      token,
      checkout: await checkout(),
      version: options.version,
      reviews: options.reviews !== undefined,
      checksOf: (page) => loader.factsFor(page).checks,
    });
    routes.publish(boot, published);
    if (previous === undefined || previous.revision === boot.revision) return;
    // Each open reader gets the pages that changed; one that missed a delta fetches the boot.
    // A change to many pages at once, a branch switch say, only names the new revision: each
    // reader then fetches the slim corpus instead of every changed page whole.
    const delta = bootDelta(previous, boot);
    const message =
      delta.pages.length > largeDelta
        ? `event: hello\ndata: ${boot.revision}\n\n`
        : `event: delta\ndata: ${JSON.stringify(delta)}\n\n`;
    listeners.forEach((response) => response.write(message));
  }

  async function start() {
    // Before the stamps and Rspack's store are read: a cache another reader code wrote goes whole.
    const cacheKey = readerCacheKey();
    await claimBuildCache(options.buildCache, cacheKey);
    const corpus = await loadCorpus();
    // The first load's facts are kept at once, not after the quiet delay: an engine that crashes or
    // is killed ends without its own cleanup.
    const kept = keepCorpus();
    await mkdir(options.generated, { recursive: true });
    await writeFile(
      join(options.generated, "base.css"),
      `@import ${JSON.stringify(rspressPreflight)} layer(rp-base);\n`,
    );
    await writeChanged(join(options.generated, "index.tsx"), indexModule);
    await serve(corpus);
    const compiled = Promise.withResolvers<void>();
    const rsbuild = await createRsbuild({
      cwd: options.generated,
      config: rsbuildConfig(options, state, cacheKey, {
        host: "127.0.0.1",
        port,
        strictPort: true,
        printUrls: false,
        historyApiFallback: true,
        // The hot-update socket and the assets answer only to this machine's names, as the API.
        allowedHosts: ["127.0.0.1", "localhost"],
        setup: (context) => {
          const instance = context.server;
          instance.middlewares.use((req, res, next) => {
            // A page of another site may not drive this server: no cross-origin request,
            // such as a POST that starts a lazy compile, reaches it.
            if (acceptsOrigin(req.headers.origin) === false) {
              res.statusCode = 403;
              res.end();
              return;
            }
            if (req.url?.startsWith("/__tack/") !== true) {
              next();
              return;
            }
            if (req.url === readerEndpoints.events) {
              if (fromThisMachine(req.headers.host ?? "") === false) {
                res.statusCode = 403;
                res.end();
                return;
              }
              if (listeners.size >= maxListeners) {
                res.statusCode = 503;
                res.end();
                return;
              }
              res.writeHead(200, {
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-store",
                Connection: "keep-alive",
              });
              res.write(`event: hello\ndata: ${boot?.revision ?? ""}\n\n`);
              listeners.add(res);
              res.on("close", () => listeners.delete(res));
              return;
            }
            void (async () => {
              const response = await routes.handle(apiRequest(req, url));
              res.statusCode = response.status;
              response.headers.forEach((value, name) => res.setHeader(name, value));
              res.end(Buffer.from(await response.arrayBuffer()));
            })().catch(next);
          });
          // The reader only runs Rsbuild's dev server, whose environments serve the built shell.
          if (context.action !== "dev") return undefined;
          const shell = () => context.server.environments["web"]?.getTransformedHtml("index");
          // Runs after Rsbuild's assets, before its fallback serves the shell at any address: a
          // request for a route no page has gets the same shell with 404, so a wrong link, or a
          // probe of one, does not pass for a page.
          return () => {
            instance.middlewares.use((req, res, next) => {
              const accept = req.headers.accept ?? "";
              if (
                (req.method !== "GET" && req.method !== "HEAD") ||
                (accept.includes("text/html") === false && accept.includes("*/*") === false) ||
                servesRoute(state.pages, new URL(req.url ?? "/", url).pathname) === true
              ) {
                next();
                return;
              }
              void (async () => {
                const html = await shell();
                if (html === undefined) {
                  next();
                  return;
                }
                res.statusCode = 404;
                res.setHeader("Content-Type", "text/html; charset=utf-8");
                res.setHeader("Cache-Control", "no-store");
                res.end(req.method === "HEAD" ? undefined : html);
              })().catch(next);
            });
          };
        },
      }),
    });
    rsbuild.addPlugins([
      {
        name: "tack-readiness",
        setup(api: RsbuildPluginAPI) {
          api.onAfterDevCompile(({ stats, isFirstCompile }) => {
            if (isFirstCompile === false) {
              compiledAgain(
                stats.hasErrors() === true
                  ? failureText(
                      compileFailure(
                        stats.toJson({ all: false, errors: true }).errors ?? [],
                        (path) => {
                          try {
                            return readFileSync(path, "utf8");
                          } catch {
                            return undefined;
                          }
                        },
                      ),
                      stats.toString({ all: false, errors: true }).trim(),
                    )
                  : undefined,
              );
              return;
            }
            if (stats.hasErrors() === true)
              compiled.reject(new Error(stats.toString({ all: false, errors: true })));
            else compiled.resolve();
          });
        },
      },
    ]);
    // Until Rsbuild's signal listeners are off, a signal may end the process: no write is under way.
    await kept;
    const server = await withoutSignalListeners(() =>
      rsbuild.startDevServer({ getPortSilently: false }),
    );
    // Rsbuild checks the host of a hot-update socket, not the page that opens it.
    guardUpgrades(server.server.httpServer);
    close = () => server.server.close();
    await compiled.promise;
  }

  /** Reloads the corpus after a save; the dev server and the open pages stay. */
  async function refresh() {
    try {
      const corpus = await loadCorpus();
      corpusFailed = false;
      await serve(corpus);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      corpusFailed = true;
      routes.fail(message);
      log(message);
    }
  }

  return {
    start,
    refresh,
    relevant: (path: string) => readerServes(path, options.input, state.pages),
    close: async () => {
      clearInterval(heartbeat);
      clearTimeout(compileErrors.timer);
      listeners.forEach((response) => response.end());
      // What the last loads changed, for the next session.
      await keepCorpus();
      await close?.();
    },
  };
}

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
          const scope = yield* Scope.fork(engineScope);
          const changes = yield* Queue.unbounded<string>();
          return yield* Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.promise(() => site.close()));
            yield* watchRoots(
              [
                request.input.project.root,
                ...request.input.resources.map((resource) => resource.sourcePath),
              ],
              join(request.generated, "watching"),
              changes,
              log,
            );
            yield* Effect.tryPromise({ try: () => site.start(), catch: (error) => error });
            // Each burst of saves reloads the corpus once, 50 ms after the last.
            yield* Stream.fromQueue(changes).pipe(
              Stream.filter((path) => site.relevant(path)),
              Stream.debounce("50 millis"),
              Stream.runForEach(() => Effect.promise(() => site.refresh())),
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
// The listeners stay: a second signal, Ctrl-C's and then the parent's, must not cut the cleanup short.
stopSignals.forEach((signal) => process.on(signal, stop));
process.once("disconnect", stop);
main.addObserver((exit) => {
  const failed = Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) === false;
  if (failed === true) console.error(Cause.pretty(exit.cause));
  // A review or drafts a reader just sent may still be on their way to disk.
  void writesSettled().then(() => process.exit(failed === true ? 1 : 0));
});
/* v8 ignore stop -- @preserve */
