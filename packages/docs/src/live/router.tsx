/**
 * The few routing APIs the reader takes from `@rspress/core/runtime`, served on the History API so
 * the live reader runs without Rspress. The Rsbuild reader aliases `@rspress/core/runtime` to this
 * module, so `runtime.tsx` and `link.tsx` keep their imports.
 *
 * A navigation waits until the live shell has loaded the next page, then changes the location: the
 * old page stays in place meanwhile, and the new one renders in the same commit as its location,
 * so a `#fragment` finds its element. Scroll positions are kept per history entry and put back
 * after Back and Forward, once the page is rendered.
 */
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

// Coverage skip: this module runs only in the browser, in the live reader the live engine serves.
/* v8 ignore start -- @preserve */

/** How the current location was reached, with React Router's names. */
export const NavigationType = { Pop: "POP", Push: "PUSH", Replace: "REPLACE" } as const;
type NavigationKind = (typeof NavigationType)[keyof typeof NavigationType];

type Location = {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  /** The history entry's key, which a scroll position is kept under. */
  readonly key: string;
};

type Snapshot = { readonly location: Location; readonly type: NavigationKind };

const positionsKey = "tack-reader-scroll";

/** The key of the current history entry: its own, or its address for entries made by the browser. */
function entryKey(): string {
  const state: unknown = window.history.state;
  if (
    typeof state === "object" &&
    state !== null &&
    "tack" in state &&
    typeof state.tack === "string"
  )
    return state.tack;
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

const read = (type: NavigationKind): Snapshot => ({
  location: {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    key: entryKey(),
  },
  type,
});

let snapshot: Snapshot = read("POP");
const listeners = new Set<() => void>();
const emit = (type: NavigationKind) => {
  snapshot = read(type);
  listeners.forEach((listener) => listener());
};

/** The live shell's page loader: it resolves once the page at a pathname can render. */
export const routes = {
  has: (_pathname: string): boolean => false,
  prepare: async (_pathname: string): Promise<void> => undefined,
};

/** The saved scroll positions by history entry. */
function positions(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(positionsKey) ?? "{}");
    return typeof saved === "object" && saved !== null
      ? Object.fromEntries(Object.entries(saved))
      : {};
  } catch {
    return {};
  }
}

/** The scroll position saved for the current history entry, if any. */
export function savedPosition(): number | undefined {
  const value = positions()[entryKey()];
  return typeof value === "number" ? value : undefined;
}

window.history.scrollRestoration = "manual";
let saving: ReturnType<typeof setTimeout> | undefined;
window.addEventListener(
  "scroll",
  () => {
    clearTimeout(saving);
    // The entry shown, not the history's current one: after Back, the old page stays on screen
    // until the next one is loaded, and its scroll must not land on the entry it goes to.
    const key = snapshot.location.key;
    saving = setTimeout(() => {
      // The 100 entries saved last: a long session does not grow the store without bound.
      const kept = Object.entries(positions())
        .filter(([entry]) => entry !== key)
        .slice(-99);
      window.sessionStorage.setItem(
        positionsKey,
        JSON.stringify(Object.fromEntries([...kept, [key, Math.round(window.scrollY)]])),
      );
    }, 100);
  },
  { passive: true },
);
let popped = 0;
window.addEventListener("popstate", () => {
  const ticket = ++popped;
  void routes.prepare(window.location.pathname).finally(() => {
    // A later Back or Forward replaces this one.
    if (ticket === popped) emit("POP");
  });
});

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const current = () => snapshot;

/** The current location, which changes on every navigation. */
export const useLocation = (): Location => useSyncExternalStore(subscribe, current).location;

/** How the current location was reached. */
export const useNavigationType = (): NavigationKind =>
  useSyncExternalStore(subscribe, current).type;

let entries = 0;
let pushed = 0;
/**
 * Moves to an in-app address once its page is loaded, adding a history entry. A later navigation
 * replaces one still loading, so a slow first click never lands after a faster second one.
 */
export async function navigate(to: string): Promise<void> {
  const ticket = ++pushed;
  await routes.prepare(new URL(to, window.location.href).pathname);
  if (ticket !== pushed) return;
  window.history.pushState({ tack: `${Date.now()}-${++entries}` }, "", to);
  emit("PUSH");
}

/** Returns the reader's navigate function, as React Router's hook does. */
export const useNavigate = () => navigate;

/** Whether an address is one of the reader's pages, as Rspress's route service answers. */
export const pathnameToRouteService = (pathname: string): { path: string } | undefined =>
  routes.has(pathname) === true ? { path: pathname } : undefined;

/** The element of the current location's page, which the live shell provides. */
export const PageContent = createContext<ReactNode>(null);

/** Renders the current page, or nothing while it loads. */
export function Content(): ReactNode {
  return useContext(PageContent);
}
/* v8 ignore stop -- @preserve */
