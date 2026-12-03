import * as nodeModule from "node:module";
import { fileURLToPath } from "node:url";
import { compiledModule, extensionlessTarget, loadPlan } from "./script-api-loader.ts";

// A package build ships the script API as its own file beside the bundle, and names it here.
// oxlint-disable-next-line eslint/no-underscore-dangle -- The package build injects this constant by its reserved name.
declare const __TACK_SCRIPT_API__: string | undefined;

/** The script API module scripts get: the package's own file, else the workspace source. */
// Coverage skip: only a built bundle defines the API file.
/* v8 ignore start -- @preserve */
export const scriptApiUrl =
  typeof __TACK_SCRIPT_API__ === "string"
    ? new URL(__TACK_SCRIPT_API__, import.meta.url).href
    : import.meta.resolve("@tackup/core/script-api");
/* v8 ignore stop -- @preserve */

type BunPluginBuilder = {
  readonly module: (
    specifier: string,
    load: () => { readonly contents: string; readonly loader: "js" },
  ) => void;
};
type BunRuntime = {
  readonly plugin: (plugin: {
    readonly name: string;
    readonly setup: (build: BunPluginBuilder) => void;
  }) => void;
};

/**
 * Makes `specifier` import the running Tack's own script API, in this process only, whatever a
 * source installed under that name. Bun ignores runtime resolve hooks for bare package names, so it
 * gets a virtual module and keeps its own TypeScript. Node gets resolve and load hooks that also
 * compile TypeScript with Sucrase (see `script-api-loader.ts`).
 */
// Coverage skip: hooks change module resolution for the whole process; the worker subprocess
// installs them, and the runtime and package gates exercise each runtime's branch.
/* v8 ignore start -- @preserve */
export const installScriptApi = (specifier: string, apiUrl: string): void => {
  if (process.versions.bun !== undefined) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The Bun global exists only under Bun, which the check above found.
    const bun = (globalThis as unknown as { readonly Bun: BunRuntime }).Bun;
    const contents = `export * from ${JSON.stringify(fileURLToPath(apiUrl))};`;
    bun.plugin({
      name: "tack-script-api",
      setup: (build) => build.module(specifier, () => ({ contents, loader: "js" })),
    });
  } else
    nodeModule.registerHooks({
      resolve: (requested, context, next) => {
        if (requested === specifier) return { url: apiUrl, shortCircuit: true };
        try {
          return next(requested, context);
        } catch (error) {
          const retry =
            error instanceof Error && "code" in error && error.code === "ERR_MODULE_NOT_FOUND"
              ? extensionlessTarget(requested, context.parentURL)
              : undefined;
          if (retry === undefined) throw error;
          return { url: retry, shortCircuit: true };
        }
      },
      load: (url, context, next) => {
        const plan = loadPlan(url, context);
        if (plan === "compile") return compiledModule(url);
        return plan === "json"
          ? next(url, {
              ...context,
              importAttributes: { ...context.importAttributes, type: "json" },
            })
          : next(url, context);
      },
    });
};
/* v8 ignore stop -- @preserve */
