/**
 * The reader engine: a process of its own that serves `ReaderEngineRpcs` on its IPC channel, with
 * an Rsbuild app.
 *
 * The browser loads the app once. It fetches a slim corpus over HTTP, and each page is a module
 * compiled with Rspress's MDX loader, on first opening. The dev server never restarts: on a save
 * the watcher reloads the corpus and sends open readers the documents that changed over
 * server-sent events, and Rspack's hot updates replace the changed pages in place.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createRsbuild,
  type RsbuildConfig,
  type RsbuildPlugin,
  type RsbuildPluginAPI,
} from "@rsbuild/core";
import { pluginReact } from "@rsbuild/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
import { ReaderEngineRpcs, type ReviewSaved } from "@tackup/definitions";
import { Cause, Effect, Exit, Layer, PubSub, Queue, Scope, Stream } from "effect";
import { RpcServer } from "effect/rpc";
import { readerBoot } from "./boot.ts";
import { readCheckout } from "./checkout.ts";
import { engineRunnerPlatform } from "./engine-channel.ts";
import { apiRequest, portFor, startError, watchRoots } from "./engine-support.ts";
import { lucideIconsDirectory } from "./icons/catalog-builder.ts";
import { corpusIconNames, iconModuleSource } from "./icons/collect.ts";
import { isolateReaderStylesheet } from "./postcss.ts";
import { loadProjectCorpus } from "./project-corpus.ts";
import { readerFile } from "./reader-files.ts";
import { resourceIdentity } from "./resource.ts";
import { answeredCount } from "./review-store.ts";
import { readerRoutes } from "./routes.ts";
import type { ReaderBoot } from "./runtime.tsx";
import { readerMarkdown } from "./markdown.ts";
import { sourceVersion } from "./source-version.ts";
import { linkTargets } from "./source.ts";
import type { ReaderDocument, ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";
import { appearanceKey } from "./app/appearance.ts";
import { bootDelta, largeDelta, settingsGeneration } from "./app/delta.ts";
import { searchTexts, slimBoot } from "./app/slim.ts";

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
/** The names a browser reaches the reader by, as `routes.ts` accepts them. */
const thisMachine = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/;
/** Open reader tabs a session serves live updates to; more are refused. */
const maxListeners = 32;

/**
 * The generated module that publishes the pages, icons and customizations to the shell. Each
 * document of the corpus is one lazy import, so the corpus alone decides what is a page; an added
 * or removed document rewrites this module, and Rspack compiles that one page.
 */
function pagesModule(corpus: ReaderProjectCorpus): string {
  const module = (path: string | undefined) =>
    path === undefined ? "Promise.resolve({})" : `import(${JSON.stringify(path)})`;
  const customizations = corpus.resources
    .filter((resource) => resource.config !== undefined)
    .map(
      (resource) =>
        `${JSON.stringify(resourceIdentity(resource.resource))}: async () => { const [navigation, layouts, components] = await Promise.all([${module(resource.config?.navigation.module)}, ${module(resource.config?.layouts.module)}, ${module(resource.config?.components.module)}]); return { Navigation: navigation.Navigation ?? navigation.default, layouts: layouts.layouts ?? layouts.default, components: components.components ?? components.default }; }`,
    )
    .join(",\n  ");
  return `import { publish } from ${JSON.stringify(readerFile("app/registry.ts"))};
import { icons } from "./icons.tsx";

const pages = {
  ${corpus.documents.map((document) => `${JSON.stringify(document.path)}: () => import(${JSON.stringify(document.path)})`).join(",\n  ")}
};
publish({
  pages,
  icons,
  customizations: {
  ${customizations}
  },
});
// A page added, removed or changed updates this module: it runs again and publishes anew.
if (import.meta.webpackHot) import.meta.webpackHot.accept();
`;
}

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

/**
 * The stamp of a page: a file each compiled page depends on, holding what its compile draws from
 * beyond its own text, which Rspack cannot see: what its links resolve to against the corpus
 * routes, and its block versions, which include the fragments and data files it reads. The engine
 * rewrites a stamp only when that changes, so Rspack compiles exactly the pages it affects.
 */
async function stampOf(
  document: ReaderDocument,
  routes: ReadonlyMap<string, string>,
): Promise<string> {
  // The other files its blocks draw on, by content: the page's own text is not in its stamp, so
  // an edit of the page compiles it once, from the save, and not again from its stamp.
  const files = [
    ...new Set(
      document.blocks
        .flatMap((block) => block.contributors)
        .map((reference) => reference.path)
        .filter((path) => path !== document.path),
    ),
  ].sort();
  const contents = await Promise.all(
    files.map(async (path) => [path, sourceVersion(await readFile(path, "utf8").catch(() => ""))]),
  );
  return JSON.stringify({ links: linkTargets(document, routes), files: contents });
}

/** Writes the stamps of a corpus that changed since `written`, which it updates. */
async function writeStamps(
  buildCache: string,
  corpus: ReaderProjectCorpus,
  written: Map<string, string>,
): Promise<void> {
  const pageRoutes = new Map(corpus.documents.map(({ path, route }) => [resolve(path), route]));
  await mkdir(join(buildCache, "stamps"), { recursive: true });
  await Promise.all(
    corpus.documents.map(async (document) => {
      const stamp = await stampOf(document, pageRoutes);
      if (written.get(document.path) === stamp) return;
      written.set(document.path, stamp);
      await writeChanged(stampPath(buildCache, document.path), stamp);
    }),
  );
  const kept = new Set(corpus.documents.map((document) => document.path));
  [...written.keys()]
    .filter((path) => kept.has(path) === false)
    .forEach((path) => written.delete(path));
}

/** Makes each page depend on its stamp, so it compiles again when the stamp changes. */
const stampPlugin = (buildCache: string): RsbuildPlugin => ({
  name: "tack-page-stamps",
  setup(api) {
    api.transform({ test: /\.mdx?$/ }, ({ code, resourcePath, addDependency }) => {
      addDependency(stampPath(buildCache, resourcePath));
      return code;
    });
  },
});

/** Where the stamp of the page at `path` is kept: beside the build cache, across sessions. */
const stampPath = (buildCache: string, path: string) =>
  join(
    buildCache,
    "stamps",
    `${createHash("sha256").update(resolve(path)).digest("hex").slice(0, 32)}.json`,
  );

/** Writes a generated file only when its text changed, so an unchanged write starts no update. */
async function writeChanged(path: string, text: string): Promise<boolean> {
  const previous = await readFile(path, "utf8").catch(() => undefined);
  if (previous === text) return false;
  await writeFile(path, text);
  return true;
}

type SiteOptions = {
  readonly input: ReaderProjectInput;
  readonly theme: string;
  readonly buildCache: string;
  readonly version?: string;
  readonly reviews?: string;
};

/** The Rsbuild configuration of the reader's dev server. */
function readerConfig(
  options: SiteOptions,
  state: { documents: ReaderDocument[]; pages: { path: string; route: string }[] },
  server: RsbuildConfig["server"],
): RsbuildConfig {
  const sourceOptions = {
    worktree: (path: string) =>
      state.documents.find((document) => document.path === path)?.resource?.sourcePath ??
      options.input.resources.find((resource) => {
        const withinSource = relative(resource.sourcePath, path);
        return (
          withinSource !== ".." && !withinSource.startsWith(`..${sep}`) && !isAbsolute(withinSource)
        );
      })?.sourcePath ??
      options.input.project.root,
    // The same array, updated in place: each page compile reads the routes as they are then.
    pages: state.pages,
  };
  return {
    // The project is the root, as for Rspress: its tsconfig and PostCSS configuration apply to the
    // modules its sources import. Everything Rsbuild writes goes to the theme and the build cache.
    root: options.input.project.root,
    mode: "development",
    plugins: [
      pluginReact({ fastRefresh: false, swcReactOptions: { development: false } }),
      stampPlugin(options.buildCache),
    ],
    source: {
      entry: { index: join(options.theme, "index.tsx") },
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
          children: `{const s=localStorage.getItem(${JSON.stringify(appearanceKey)});const d=s==='dark'||(s!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.classList.toggle('rp-dark',d);document.documentElement.style.colorScheme=d?'dark':'light'}`,
        },
      ],
    },
    output: { distPath: { root: join(options.theme, "dist") }, cleanDistPath: true },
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
    // No digest of the page list: each page depends on its own stamp (see `stampOf`), so an added
    // or removed page compiles the pages it changes and the cache keeps every other one.
    performance: {
      buildCache: {
        cacheDirectory: join(options.buildCache, "reader"),
        buildDependencies: [
          fileURLToPath(import.meta.url),
          readerFile("source.ts"),
          readerFile("markdown.ts"),
        ],
      },
    },
    tools: {
      // The `process.env.NODE_ENV` above is the one definition; Rspack would add a second.
      rspack: (rspackConfig) => {
        rspackConfig.optimization = { ...rspackConfig.optimization, nodeEnv: false };
      },
      // As Rspress compiles pages: type-only imports in authored modules are not kept.
      swc: { jsc: { transform: { verbatimModuleSyntax: false } } },
      // Tailwind compiles reader.css alone; every other stylesheet keeps the worktree's PostCSS.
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
  const generation = randomUUID();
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
  const state = {
    documents: [] as ReaderDocument[],
    pages: [] as { path: string; route: string }[],
  };
  let boot: ReaderBoot | undefined;
  let served: ReaderProjectCorpus | undefined;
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
    if (compileErrors.shown === true && served !== undefined && corpusFailed === false) {
      compileErrors.shown = false;
      routes.publish(served, settingsGeneration(generation, served));
    }
  }

  /** Makes a loaded corpus the one served, and tells every open reader its revision. */
  async function serve(corpus: ReaderProjectCorpus) {
    state.documents = corpus.documents;
    state.pages.splice(
      0,
      state.pages.length,
      ...corpus.documents.map(({ path, route }) => ({ path, route })),
    );
    // Stamps first: a page `pages.ts` adds is compiled with its stamp in place.
    await writeStamps(options.buildCache, corpus, stamps);
    const icons = iconModuleSource(await corpusIconNames(corpus), lucideIconsDirectory());
    await writeChanged(join(options.theme, "icons.tsx"), icons);
    await writeChanged(join(options.theme, "pages.ts"), pagesModule(corpus));
    const previous = boot;
    const published = settingsGeneration(generation, corpus);
    boot = readerBoot({
      input: options.input,
      corpus,
      generation: published,
      token,
      checkout: await checkout(),
      version: options.version,
      reviews: options.reviews !== undefined,
    });
    served = corpus;
    routes.publish(corpus, published);
    if (previous === undefined || previous.revision === boot.revision) return;
    // Each open reader gets the documents that changed; one that missed a delta fetches the boot.
    // A change to many documents at once, a branch switch say, only names the new revision: each
    // reader then fetches the slim corpus instead of every changed document whole.
    const delta = bootDelta(previous, boot);
    const message =
      delta.documents.length > largeDelta
        ? `event: hello\ndata: ${boot.revision}\n\n`
        : `event: delta\ndata: ${JSON.stringify(delta)}\n\n`;
    listeners.forEach((response) => response.write(message));
  }

  async function start() {
    const corpus = await loadProjectCorpus(options.input);
    await mkdir(options.theme, { recursive: true });
    await writeFile(
      join(options.theme, "base.css"),
      `@import ${JSON.stringify(rspressPreflight)} layer(rp-base);\n`,
    );
    await writeChanged(join(options.theme, "index.tsx"), indexModule);
    await serve(corpus);
    const compiled = Promise.withResolvers<void>();
    const rsbuild = await createRsbuild({
      cwd: options.theme,
      config: readerConfig(options, state, {
        host: "127.0.0.1",
        port,
        strictPort: true,
        printUrls: false,
        historyApiFallback: true,
        // The hot-update socket and the assets answer only to this machine's names, as the API.
        allowedHosts: ["127.0.0.1", "localhost"],
        setup: ({ server: instance }) => {
          instance.middlewares.use((req, res, next) => {
            // A page of another site may not drive this server: no cross-origin request,
            // such as a POST that starts a lazy compile, reaches it.
            const origin = req.headers.origin;
            const from = origin !== undefined && URL.canParse(origin) ? new URL(origin).host : "";
            if (origin !== undefined && thisMachine.test(from) === false) {
              res.statusCode = 403;
              res.end();
              return;
            }
            if (req.url?.startsWith("/__tack/") !== true) {
              next();
              return;
            }
            if (thisMachine.test(req.headers.host ?? "") === false) {
              res.statusCode = 403;
              res.end();
              return;
            }
            if (req.url === "/__tack/events") {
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
            // The corpus in three parts: the slim index, one document's details, and every
            // document's search text, each loaded when the reader needs it.
            const answer = (body: unknown, status = 200) => {
              res.statusCode = status;
              res.setHeader("Content-Type", "application/json");
              res.setHeader("Cache-Control", "no-store");
              res.end(JSON.stringify(body));
            };
            const requested = new URL(req.url, url);
            if (requested.pathname === "/__tack/boot" && boot !== undefined) {
              answer(slimBoot(boot));
              return;
            }
            if (requested.pathname === "/__tack/document" && boot !== undefined) {
              const path = requested.searchParams.get("path");
              const document = boot.documents.find((item) => item.path === path);
              answer(
                document ?? { error: "No such document." },
                document === undefined ? 404 : 200,
              );
              return;
            }
            if (requested.pathname === "/__tack/search-text" && boot !== undefined) {
              answer(searchTexts(boot));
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
                  ? stats.toString({ all: false, errors: true }).trim()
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
    const server = await rsbuild.startDevServer({ getPortSilently: false });
    close = () => server.server.close();
    await compiled.promise;
  }

  /** Reloads the corpus after a save; the dev server and the open pages stay. */
  async function refresh() {
    try {
      const corpus = await loadProjectCorpus(options.input);
      corpusFailed = false;
      await serve(corpus);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      corpusFailed = true;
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
      state.documents.some((document) =>
        document.blocks.some((block) =>
          [...block.contributors, ...(block.implementations ?? [])].some(
            (reference) => reference.path === path,
          ),
        ),
      )
    );
  }
  return {
    start,
    refresh,
    relevant,
    close: async () => {
      clearInterval(heartbeat);
      clearTimeout(compileErrors.timer);
      listeners.forEach((response) => response.end());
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
              join(request.theme, "watching"),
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
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
process.once("disconnect", stop);
main.addObserver((exit) => {
  if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) === false)
    console.error(Cause.pretty(exit.cause));
  process.exit(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) === false ? 1 : 0);
});
/* v8 ignore stop -- @preserve */
