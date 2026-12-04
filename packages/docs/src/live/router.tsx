/**
 * The few routing APIs the reader takes from `@rspress/core/runtime`, served on the History API so
 * the live reader runs without Rspress. The Rsbuild reader aliases `@rspress/core/runtime` to this
 * module, so `runtime.tsx` and `link.tsx` keep their imports.
 */
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

/** How the current location was reached, with React Router's names. */
export const NavigationType = { Pop: "POP", Push: "PUSH", Replace: "REPLACE" } as const;
type NavigationKind = (typeof NavigationType)[keyof typeof NavigationType];

type Location = {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly key: string;
};

type Snapshot = { readonly location: Location; readonly type: NavigationKind };

let counter = 0;
const read = (type: NavigationKind): Snapshot => ({
  location: {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    key: `${++counter}`,
  },
  type,
});

let snapshot: Snapshot = typeof window === "undefined" ? read("POP") : read("POP");
const listeners = new Set<() => void>();
const emit = (type: NavigationKind) => {
  snapshot = read(type);
  listeners.forEach((listener) => listener());
};
if (typeof window !== "undefined") window.addEventListener("popstate", () => emit("POP"));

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

/** Moves to an in-app address, adding a history entry. */
export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (options.replace === true) window.history.replaceState(window.history.state, "", to);
  else window.history.pushState(null, "", to);
  emit(options.replace === true ? "REPLACE" : "PUSH");
}

/** Returns the reader's navigate function, as React Router's hook does. */
export const useNavigate = () => async (to: string) => navigate(to);

/** The documents' routes, which the live shell keeps current; a link to one stays in the app. */
export const routes = { has: (_pathname: string): boolean => false };

/** Whether an address is one of the reader's pages, as Rspress's route service answers. */
export const pathnameToRouteService = (pathname: string): { path: string } | undefined =>
  routes.has(pathname) === true ? { path: pathname } : undefined;

/** The element of the current location's page, which the live shell provides. */
export const PageContent = createContext<ReactNode>(null);

/** Renders the current page, or nothing while it loads. */
export function Content(): ReactNode {
  return useContext(PageContent);
}
