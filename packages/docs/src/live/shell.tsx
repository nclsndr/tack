/**
 * The live reader's shell: it loads the corpus over HTTP, renders `ReaderLayout` around the page of
 * the current location, and applies saved changes in place. Rspack's hot updates replace a changed
 * page module; a server-sent event says the corpus changed, and the shell fetches it again. Nothing
 * reloads the window, so the reading position, the open folders and the sidebar's scroll stay.
 */
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { documentAt } from "../document-route.ts";
import { ReaderLayout, type ReaderBoot, type ReaderCustomization } from "../runtime.tsx";
import { currentRegistry, subscribe, type PageModule } from "./registry.ts";
import { PageContent, routes, useLocation } from "./router.tsx";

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
  useEffect(() => {
    let mounted = true;
    setCustomization({
      customizations: {},
      pendingResources: Object.keys(registry.customizations),
      resourceErrors: {},
    });
    void Promise.all(
      Object.entries(registry.customizations).map(async ([resource, load]) => {
        try {
          const value = await load();
          if (mounted === false) return;
          setCustomization((previous) => ({
            ...previous,
            customizations: {
              ...previous.customizations,
              [resource]: value,
            },
            pendingResources: (previous.pendingResources ?? []).filter((key) => key !== resource),
          }));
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
  }, [registry.customizations]);
  return customization;
}

/** The shell around `ReaderLayout`: corpus, page module and live updates. */
function LiveReader({ initial }: { initial: ReaderBoot }) {
  const [boot, setBoot] = useState(initial);
  const registry = useSyncExternalStore(subscribe, currentRegistry);
  const customization = useCustomization();
  const { pathname } = useLocation();
  const current = documentAt(boot.documents, pathname);
  const [page, setPage] = useState<{ path: string; render: PageModule["default"] } | null>(null);
  routes.has = (path) => documentAt(boot.documents, path) !== undefined;

  const refresh = () => {
    void fetchBoot().then((next) =>
      setBoot((previous) => (previous.revision === next.revision ? previous : next)),
    );
  };

  useEffect(() => {
    if (TACK_READER_MODE === "static") return undefined;
    const events = new EventSource("/__tack/events");
    events.addEventListener("revision", (event) => {
      if (event instanceof MessageEvent && event.data !== boot.revision) refresh();
    });
    return () => events.close();
  }, [boot.revision]);

  const load = current === undefined ? undefined : registry.pages[current.path];
  useEffect(() => {
    if (current === undefined || load === undefined) return undefined;
    let live = true;
    void load().then((module) => {
      if (live === true) setPage({ path: current.path, render: module.default });
    });
    return () => {
      live = false;
    };
  }, [current?.path, load]);

  const render = page !== null && page.path === current?.path ? page.render : null;
  return (
    <PageContent.Provider value={render === null ? null : <StablePage key={current?.path} />}>
      <PageFunction.Provider value={render}>
        <ReaderLayout
          boot={boot}
          customization={customization}
          icons={registry.icons}
          pageRevision={current?.path ?? ""}
          {...(TACK_READER_MODE === "static"
            ? { statusPolling: false }
            : { onRevision: () => refresh() })}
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
