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

/**
 * The JavaScript this worker compiled each script file to, by path, so a stack frame's column can
 * be turned back into the column of the TypeScript it came from.
 */
const compiled = new Map<string, string>();

/** Compiles one TypeScript file into a module load result, and keeps the compiled code. */
export const compiledModule = (
  url: string,
): { readonly format: "module"; readonly source: string; readonly shortCircuit: true } => {
  const path = fileURLToPath(url);
  const source = compileTypeScript(readFileSync(path, "utf8"), path);
  compiled.set(path, source);
  return { format: "module" as const, source, shortCircuit: true as const };
};

/**
 * The column in a compiled file's TypeScript of the code at a column of its compiled line. The
 * compiler keeps every line where it was and only removes type syntax inside a line, so the
 * compiled line is the source line with parts left out: walking both in step finds each compiled
 * character in the source. A file this worker did not compile, or a line the walk cannot follow,
 * keeps its column, which is still on the right line.
 */
export const sourceColumn = (path: string, line: number, column: number): number => {
  const generated = compiled.get(path)?.split("\n")[line - 1];
  const source =
    generated === undefined ? undefined : readFileSync(path, "utf8").split("\n")[line - 1];
  if (generated === undefined || source === undefined) return column;
  let at = -1;
  for (const character of generated.slice(0, column)) {
    at = source.indexOf(character, at + 1);
    if (at === -1) return column;
  }
  return at + 1;
};
