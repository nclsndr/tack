/**
 * What the generated `pages.ts` module hands the shell: one loader per compiled page, the docs
 * icons and the source modules. Rspack's hot updates run `pages.ts` again after a page is added,
 * removed or changed; each run publishes a new registry here, and this module, which is not
 * updated, keeps the subscribers.
 */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { SourceModules } from "../runtime.tsx";
import { mark } from "./marks.ts";

// Coverage skip: this module runs only in the browser, in the reader app the engine serves.
/* v8 ignore start -- @preserve */

/** A compiled page module: MDX's content function, a function component, as its default export. */
export type PageModule = { default: (props: Record<string, never>) => ReactNode };

/** The compiled pages, icons and source modules of one run of `pages.ts`. */
export type PageRegistry = {
  /** Increments with each published registry. */
  readonly version: number;
  /** Loads a page by its absolute path. */
  readonly pages: Readonly<Record<string, () => Promise<PageModule>>>;
  readonly icons: Readonly<Record<string, LucideIcon>>;
  /** Loads the source modules a resource's reader settings name, by resource identity. */
  readonly sourceModules: Readonly<Record<string, () => Promise<SourceModules>>>;
};

let registry: PageRegistry = { version: 0, pages: {}, icons: {}, sourceModules: {} };
const listeners = new Set<() => void>();

/**
 * Makes the registry of a new run of `pages.ts` the one the shell reads. The engine generates the only
 * caller, `pages.ts`.
 * @public
 */
export function publish(next: Omit<PageRegistry, "version">): void {
  mark("tack:registry");
  registry = { ...next, version: registry.version + 1 };
  listeners.forEach((listener) => listener());
}

/** Calls `listener` after each publish; returns the unsubscribe function. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The registry published last. */
export const currentRegistry = (): PageRegistry => registry;
/* v8 ignore stop -- @preserve */
