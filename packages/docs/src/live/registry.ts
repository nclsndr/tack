/**
 * What the generated `live.ts` module hands the live shell: one loader per compiled page, the docs
 * icons and the source customizations. Rspack's hot updates run `live.ts` again after a page is
 * added, removed or changed; each run publishes a new registry here, and this module, which is not
 * updated, keeps the subscribers.
 */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { ReaderCustomization } from "../runtime.tsx";

// Coverage skip: this module runs only in the browser, in the live reader the live engine serves.
/* v8 ignore start -- @preserve */

/** A compiled page module: MDX's content function, a function component, as its default export. */
export type PageModule = { default: (props: Record<string, never>) => ReactNode };

/** The customization a source's reader configuration loads: navigation, layouts and components. */
type CustomizationModule = ReaderCustomization;

/** The compiled pages, icons and customizations of one generation of `live.ts`. */
export type LiveRegistry = {
  /** Increments with each published registry. */
  readonly version: number;
  /** Loads a page by its absolute path. */
  readonly pages: Readonly<Record<string, () => Promise<PageModule>>>;
  readonly icons: Readonly<Record<string, LucideIcon>>;
  readonly customizations: Readonly<Record<string, () => Promise<CustomizationModule>>>;
};

let registry: LiveRegistry = { version: 0, pages: {}, icons: {}, customizations: {} };
const listeners = new Set<() => void>();

/**
 * Makes a new generation of `live.ts` the one the shell reads. The engine generates the only
 * caller, `live.ts`.
 * @public
 */
export function publish(next: Omit<LiveRegistry, "version">): void {
  mark("tack:registry");
  registry = { ...next, version: registry.version + 1 };
  listeners.forEach((listener) => listener());
}

/** Calls `listener` after each publish; returns the unsubscribe function. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Marks a step of a live update for the measurement harness, keeping only recent ones. */
export function mark(name: string): void {
  if (performance.getEntriesByType("mark").length > 200) performance.clearMarks();
  performance.mark(name);
}

/** The registry published last. */
export const currentRegistry = (): LiveRegistry => registry;
/* v8 ignore stop -- @preserve */
