/**
 * The module hooks that give scripts on Node the script API and Bun's TypeScript dialect: the
 * published name resolves to the running Tack's API, TypeScript compiles with Sucrase (a type
 * imported without `import type`, enums, parameter properties, TSX), an extensionless relative
 * import finds its file, and a JSON import needs no attribute. `script-api-hooks.ts` registers them.
 * Sucrase is plain JavaScript that the package bundles, so a script needs no installed compiler.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transform } from "sucrase";

type LoadContext = {
  readonly importAttributes?: Readonly<Record<string, string | undefined>> | undefined;
};
const typeScript = /\.(?:[cm]?ts|tsx)$/;
const extensionSuffixes = [".ts", ".tsx", "/index.ts", "/index.tsx", ".js"] as const;

/**
 * Compiles one TypeScript module to JavaScript, keeping its imports as written and its syntax as
 * modern as the runtime reads it: only types, enums, parameter properties and JSX are rewritten.
 */
export const compileTypeScript = (source: string, path: string): string =>
  transform(source, {
    filePath: path,
    transforms: path.endsWith("x") ? ["typescript", "jsx"] : ["typescript"],
    jsxRuntime: "automatic",
    production: true,
    disableESTransforms: true,
  }).code;

/** The file an extensionless relative import names, trying the extensions Bun would. */
export const extensionlessTarget = (specifier: string, parentUrl: string | undefined) =>
  specifier.startsWith(".") === false || parentUrl === undefined
    ? undefined
    : extensionSuffixes
        .map((suffix) => new URL(`${specifier}${suffix}`, parentUrl))
        .find((candidate) => existsSync(fileURLToPath(candidate)))?.href;

/** How a module loads: compiled when it is the script's own TypeScript, unchanged otherwise. */
export const loadPlan = (url: string, context: LoadContext): "compile" | "json" | "default" =>
  url.endsWith(".json") && context.importAttributes?.["type"] === undefined
    ? "json"
    : url.startsWith("file:") && typeScript.test(url) && url.includes("/node_modules/") === false
      ? "compile"
      : "default";

/** Compiles one TypeScript file into a module load result. */
export const compiledModule = (
  url: string,
): { readonly format: "module"; readonly source: string; readonly shortCircuit: true } => {
  const path = fileURLToPath(url);
  return {
    format: "module" as const,
    source: compileTypeScript(readFileSync(path, "utf8"), path),
    shortCircuit: true as const,
  };
};
