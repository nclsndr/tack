/**
 * The live reader's shell: it loads the corpus over HTTP, renders `ReaderLayout` around the page of
 * the current location, and applies saved changes in place. Rspack's hot updates replace a changed
 * page module; a server-sent event says the corpus changed, and the shell fetches it again. Nothing
 * reloads the window, so the reading position, the open folders and the sidebar's scroll stay.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { documentAt } from "../document-route.ts";
import { ReaderLayout, type ReaderBoot, type ReaderCustomization } from "../runtime.tsx";
import type { ReaderDocument } from "../types.ts";
import { applyDelta, type BootDelta } from "./delta.ts";
import { slimDocument, viewBoot } from "./slim.ts";
import { currentRegistry, mark, subscribe, type PageModule } from "./registry.ts";
import { PageContent, routes, savedPosition, useLocation, useNavigationType } from "./router.tsx";

// Coverage skip: this module runs only in the browser, in the live reader the live engine serves;
// the live-update, navigation and parity harnesses of the proof of concept exercise it there.
/* v8 ignore start -- @preserve */

/** `dev` serves the API and live updates; `static` reads a corpus file written by the build. */
declare const TACK_READER_MODE: "dev" | "static";

const bootUrl = TACK_READER_MODE === "static" ? "/__tack/boot.json" : "/__tack/boot";

/** Whether a decoded body has the shape of a boot payload: a revision and documents. */
function isBoot(value: unknown): value is ReaderBoot {
  return (
    typeof value === "object" &&
    value !== null &&
    "revision" in value &&
    typeof value.revision === "string" &&
    "documents" in value &&
    Array.isArray(value.documents)
  );
}

async function fetchBoot(): Promise<ReaderBoot> {
  const response = await fetch(bootUrl, { cache: "no-store" });
  if (response.ok === false)
    throw new Error(`The reader corpus did not load (${response.status}).`);
  const body: unknown = await response.json();
  if (isBoot(body) === false) throw new Error("The reader corpus is not a reader boot payload.");
  return body;
}

/** The details loaded so far, by document path: each document whole, as the corpus holds it. */
const details = new Map<string, ReaderDocument>();

/** Whether a decoded body is a whole document. */
function isDocument(value: unknown): value is ReaderDocument {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    typeof value.path === "string" &&
    "blocks" in value &&
    Array.isArray(value.blocks)
  );
}

/** Loads one document whole, unless it is loaded already. */
async function loadDetails(path: string): Promise<void> {
  if (details.has(path)) return;
  const url =
    TACK_READER_MODE === "static"
      ? `/__tack/documents${path.split("/").map(encodeURIComponent).join("/")}.json`
      : `/__tack/document?path=${encodeURIComponent(path)}`;
  const response = await fetch(url, { cache: "no-store" });
  if (response.ok === false) return;
  const body: unknown = await response.json();
  if (isDocument(body) === true) details.set(path, body);
}

/** Loads every document's search text, by path. */
async function loadSearchTexts(): Promise<Record<string, string>> {
  const response = await fetch(
    TACK_READER_MODE === "static" ? "/__tack/search-text.json" : "/__tack/search-text",
    { cache: "no-store" },
  );
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null
    ? Object.fromEntries(
        Object.entries(body).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {};
}

/** Whether a decoded event is a boot delta, as `delta.ts` builds it. */
function isDelta(value: unknown): value is BootDelta {
  return (
    typeof value === "object" &&
    value !== null &&
    "since" in value &&
    typeof value.since === "string" &&
    "revision" in value &&
    typeof value.revision === "string" &&
    "order" in value &&
    Array.isArray(value.order) &&
    "documents" in value &&
    Array.isArray(value.documents) &&
    "boot" in value &&
    typeof value.boot === "object"
  );
}

/** The blocks at least partly below the sticky header and in the viewport, with their offsets. */
function visibleBlocks(): { element: Element; top: number }[] {
  return [...document.querySelectorAll(".tack-sheet [data-source-id]")]
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > 64 && rect.top < window.innerHeight)
    .slice(0, 12)
    .map(({ element, rect }) => ({ element, top: rect.top }));
}

/** Whether a navigation only moved between anchors of the page already shown. */
function sameDocumentJump(
  previous: ReturnType<typeof useLocation> | null,
  next: ReturnType<typeof useLocation>,
): boolean {
  return (
    previous !== null &&
    previous.pathname === next.pathname &&
    previous.search === next.search &&
    previous.hash !== next.hash
  );
}

/** The content function of the open page, called in place so a new version reconciles. */
const PageFunction = createContext<PageModule["default"] | null>(null);

/**
 * Renders the open page by calling its MDX content function. A hot update hands a new function;
 * calling it here, instead of mounting it as its own component type, lets React keep every DOM
 * node the edit did not change, so the page does not jump.
 */
function StablePage() {
  const render = useContext(PageFunction);
  return render === null ? null : render({});
}

/** Loads every source customization the registry names, as today's theme does at boot. */
function useCustomization(): ReaderCustomization {
  const registry = useSyncExternalStore(subscribe, currentRegistry);
  const [customization, setCustomization] = useState<ReaderCustomization>({
    customizations: {},
    pendingResources: Object.keys(registry.customizations),
    resourceErrors: {},
  });
  // Every hot update runs the loaders again, since one may have changed a customization module.
  // A resource shown once is never pending again, and an unchanged result keeps its identity, so
  // the open page is neither replaced by a loading notice nor rendered again for nothing.
  useEffect(() => {
    let mounted = true;
    void Promise.all(
      Object.entries(registry.customizations).map(async ([resource, load]) => {
        try {
          const value = await load();
          if (mounted === false) return;
          setCustomization((previous) => {
            const shown = previous.customizations?.[resource];
            const same =
              shown !== undefined &&
              shown.Navigation === value.Navigation &&
              shown.layouts === value.layouts &&
              shown.components === value.components;
            return {
              ...previous,
              customizations:
                same === true && previous.customizations !== undefined
                  ? previous.customizations
                  : { ...previous.customizations, [resource]: value },
              pendingResources: (previous.pendingResources ?? []).filter((key) => key !== resource),
              resourceErrors: Object.fromEntries(
                Object.entries(previous.resourceErrors ?? {}).filter(([key]) => key !== resource),
              ),
            };
          });
        } catch (error) {
          if (mounted === false) return;
          setCustomization((previous) => ({
            ...previous,
            pendingResources: (previous.pendingResources ?? []).filter((key) => key !== resource),
            resourceErrors: {
              ...previous.resourceErrors,
              [resource]: error instanceof Error ? error.message : String(error),
            },
          }));
        }
      }),
    );
    return () => {
      mounted = false;
    };
  }, [registry]);
  return customization;
}

/** A loaded page: its content function, and a number that changes with each new version. */
type LoadedPage = { readonly render: PageModule["default"]; readonly version: number };
/** The pages loaded so far, by document path. */
const loadedPages = new Map<string, LoadedPage>();
let pageVersions = 0;

/**
 * Loads a page from the current registry. A page that fails to load renders as that failure, so
 * the presentation boundary shows it instead of an empty article.
 * @returns The page, the same object when its module did not change, or `undefined` for a path the
 * registry does not hold.
 */
async function loadPage(path: string): Promise<LoadedPage | undefined> {
  const loader = currentRegistry().pages[path];
  if (loader === undefined) return undefined;
  let render: PageModule["default"];
  try {
    render = (await loader()).default;
  } catch (error) {
    render = () => {
      throw error;
    };
  }
  const known = loadedPages.get(path);
  if (known?.render === render) return known;
  const page = { render, version: ++pageVersions };
  loadedPages.set(path, page);
  return page;
}

/** The shell around `ReaderLayout`: corpus, page module and live updates. */
function LiveReader({ initial }: { initial: ReaderBoot }) {
  const [boot, setBoot] = useState(initial);
  // The boot the next delta applies to; a state update would reach the event handlers too late.
  const latest = useRef(boot);
  const registry = useSyncExternalStore(subscribe, currentRegistry);
  const customization = useCustomization();
  const location = useLocation();
  const { pathname } = location;
  const navigationType = useNavigationType();
  const [, rendered] = useReducer((count: number) => count + 1, 0);
  const [texts, setTexts] = useState<Record<string, string> | undefined>(undefined);
  // Built on every render, not memoized: the details map fills outside React, also while the
  // router prepares a page, and the open document must be whole when its page renders.
  const view = viewBoot(boot, details, texts);
  const current = documentAt(boot.documents, pathname);
  const module = current === undefined ? undefined : loadedPages.get(current.path);
  // A page renders once its module and its details are both loaded.
  const page = current !== undefined && details.has(current.path) ? module : undefined;
  routes.has = (path) => documentAt(latest.current.documents, path) !== undefined;
  // The router changes the location once the next page and its details are loaded.
  routes.prepare = async (path) => {
    const target = documentAt(latest.current.documents, path);
    if (target === undefined) return;
    await Promise.all([
      loadedPages.has(target.path) ? undefined : loadPage(target.path),
      loadDetails(target.path),
    ]);
  };

  // The open document's details, when it was not opened through the router.
  useEffect(() => {
    if (current === undefined || details.has(current.path)) return undefined;
    let live = true;
    void loadDetails(current.path).then(() => {
      if (live === true) rendered();
    });
    return () => {
      live = false;
    };
  }, [current?.path, boot]);

  // The search text comes the first time the search box is used, or at once for an address
  // that already searches.
  const searching = useRef(false);
  useEffect(() => {
    const search = () => {
      if (searching.current === true) return;
      searching.current = true;
      void loadSearchTexts().then(setTexts, () => {
        searching.current = false;
      });
    };
    if (new URLSearchParams(window.location.search).has("q") === true) search();
    const focused = (event: FocusEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.type === "search") search();
    };
    document.addEventListener("focusin", focused);
    return () => document.removeEventListener("focusin", focused);
  }, []);

  // The blocks in view before an update, put back at the same offset once it is rendered.
  const pinned = useRef<ReturnType<typeof visibleBlocks> | null>(null);
  const pin = () => {
    pinned.current ??= visibleBlocks();
  };
  useLayoutEffect(() => {
    const saved = pinned.current;
    pinned.current = null;
    if (saved === null) return;
    mark("tack:commit");
    const kept = saved.find(({ element }) => element.isConnected);
    if (kept === undefined) return;
    const shift = kept.element.getBoundingClientRect().top - kept.top;
    if (Math.abs(shift) >= 1) window.scrollBy(0, shift);
  });

  const show = (next: ReaderBoot) => {
    latest.current = next;
    pin();
    setBoot(next);
  };
  // Only the latest fetch may land: an older answer arriving last would show an older corpus.
  const fetches = useRef(0);
  const refresh = () => {
    const ticket = ++fetches.current;
    fetchBoot()
      .then((next) => {
        if (ticket !== fetches.current || next.revision === latest.current.revision) return;
        // A whole new corpus: the details and search text loaded so far may be stale.
        details.clear();
        if (searching.current === true) void loadSearchTexts().then(setTexts);
        show(next);
      })
      // A failed fetch leaves the corpus shown; the status check marks the reader as reconnecting.
      .catch(() => undefined);
  };

  useEffect(() => {
    if (TACK_READER_MODE === "static") return undefined;
    // One stream for the session. It reconnects on its own; each connection starts with the
    // server's revision, and a reader that missed changes meanwhile fetches the whole corpus.
    const events = new EventSource("/__tack/events");
    events.addEventListener("hello", (event) => {
      if (event instanceof MessageEvent && event.data !== latest.current.revision) refresh();
    });
    events.addEventListener("delta", (event) => {
      if (event instanceof MessageEvent === false || typeof event.data !== "string") return;
      mark("tack:delta");
      const delta: unknown = JSON.parse(event.data);
      const next = isDelta(delta) ? applyDelta(latest.current, delta) : undefined;
      if (next === undefined || isDelta(delta) === false) {
        refresh();
        return;
      }
      // A delta sends changed documents whole: they become the details, and the index keeps them
      // slim, as the rest; the search text follows when it is loaded.
      const changed = new Set(delta.documents.map((document) => document.path));
      delta.documents.forEach((document) => details.set(document.path, document));
      setTexts((previous) =>
        previous === undefined
          ? previous
          : {
              ...previous,
              ...Object.fromEntries(delta.documents.map((item) => [item.path, item.searchText])),
            },
      );
      show({
        ...next,
        documents: next.documents.map((item) =>
          changed.has(item.path) ? slimDocument(item) : item,
        ),
      });
    });
    return () => events.close();
  }, []);

  // The open page is loaded when missing, and again after each hot update, which may have replaced
  // it; the other pages loaded may be stale then, and load again when opened.
  const seenRegistry = useRef(registry);
  useEffect(() => {
    if (seenRegistry.current !== registry) {
      seenRegistry.current = registry;
      [...loadedPages.keys()]
        .filter((path) => path !== current?.path)
        .forEach((path) => loadedPages.delete(path));
    }
    if (current === undefined) return undefined;
    let live = true;
    const before = loadedPages.get(current.path);
    void loadPage(current.path).then((loaded) => {
      if (live === false || loaded === undefined || loaded === before) return;
      // A new version of the open page keeps the reader where it was.
      if (before !== undefined) pin();
      rendered();
    });
    return () => {
      live = false;
    };
  }, [current?.path, registry]);

  // Back, Forward and a reload put the entry's scroll position back once its page is rendered,
  // once per navigation: the location object is new for each one.
  const restored = useRef<ReturnType<typeof useLocation> | null>(null);
  useLayoutEffect(() => {
    if (navigationType !== "POP" || page === undefined || restored.current === location) return;
    const previous = restored.current;
    restored.current = location;
    const fragment = () =>
      document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    // A move between anchors of this page goes to the anchor: after a click the browser is
    // already there; Back and Forward between anchors need it, as scrolling is restored by hand.
    if (sameDocumentJump(previous, location) === true) {
      fragment();
      return;
    }
    const position = savedPosition();
    if (position !== undefined) window.scrollTo(0, position);
    // A page opened at a fragment: its element exists only now that the page is rendered.
    else if (location.hash !== "") fragment();
  }, [location, navigationType, page]);

  const render = page?.render ?? null;
  return (
    <PageContent.Provider value={render === null ? null : <StablePage key={current?.path} />}>
      <PageFunction.Provider value={render}>
        <ReaderLayout
          boot={view}
          customization={customization}
          icons={registry.icons}
          pageRevision={`${current?.path ?? ""}:${page?.version ?? 0}`}
          {...(TACK_READER_MODE === "static"
            ? { statusPolling: false }
            : {
                // The event stream normally brings the revision first; the status check only
                // catches a reader that is still behind a second later.
                onRevision: (revision: string) => {
                  setTimeout(() => {
                    if (latest.current.revision !== revision) refresh();
                  }, 1000);
                },
              })}
        />
      </PageFunction.Provider>
    </PageContent.Provider>
  );
}

/** Starts the reader in `#root` once the corpus has loaded. */
export async function startLiveReader(): Promise<void> {
  const container = document.getElementById("root");
  if (container === null) throw new Error("The reader page has no #root element.");
  const root = createRoot(container);
  try {
    root.render(<LiveReader initial={await fetchBoot()} />);
  } catch (error) {
    root.render(<p role="alert">{error instanceof Error ? error.message : String(error)}</p>);
  }
}
/* v8 ignore stop -- @preserve */
