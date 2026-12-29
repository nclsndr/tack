/**
 * The import check: whether the reader can load what a page or a source module imports. It keeps each
 * import within its source and compiles each module for the browser without running it. Every load of
 * a corpus applies it, so the reader, search and `tack source check` skip the same pages for the same
 * reasons. Without the payload package, which holds the resolver and the compiler, no package or
 * module is checked: nothing can serve the pages then, and search still finds them.
 */
import { readFile, realpath } from "node:fs/promises";
import { dirname, extname, isAbsolute, resolve } from "node:path";
import { inside, outsideSource, ReaderConfigurationError } from "./config.ts";
import { errorText } from "./error-text.ts";
import { failureText } from "./failure.ts";
import { checkBrowserBuild, packageResolver, readerPackages, scanImports } from "./host.ts";

/** Where a document imports something: its file, the line of the import, and the specifier. */
type ImportPlace = {
  readonly file: string;
  readonly line: number;
  readonly specifier: string;
};

/** An import of a document, or of a fragment it includes, that is a module or a package. */
export type ModuleImport = ImportPlace & {
  /** The file a relative import resolved to; absent for a package. */
  readonly module?: string;
};

/** An import the reader cannot load, which skips every page that needs it. */
export class PageImportError extends ReaderConfigurationError {
  override name = "PageImportError";
  readonly file: string;
  readonly line: number;
  /** Why the import cannot be loaded, without its place. */
  readonly reason: string;

  constructor({ file, line }: Pick<ImportPlace, "file" | "line">, reason: string) {
    super(failureText({ file, line, summary: reason }));
    this.file = file;
    this.line = line;
    this.reason = reason;
  }
}

/**
 * The error of an import whose file is found, but fails for a reason of its own. An import that
 * fails inside a fragment keeps its own place.
 */
export const unusableImport = (place: ImportPlace, error: unknown): PageImportError =>
  error instanceof PageImportError
    ? error
    : new PageImportError(
        place,
        `imported ${place.specifier.startsWith(".") === true ? "source" : "package"} ${place.specifier} cannot be used: ${errorText(error)}`,
      );

/** The value of every step, or the first failure in the order given, whichever failed first in time. */
export async function allInOrder<T>(steps: ReadonlyArray<Promise<T>>): Promise<T[]> {
  return (await Promise.allSettled(steps)).map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

const moduleExtensions = [".ts", ".tsx", ".js", ".jsx", ".json"];
const assetExtensions = [".css", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp"];

/** Whether a specifier names a file by its whole path, which no source may. */
const isAbsoluteImport = (specifier: string) =>
  isAbsolute(specifier) === true || specifier.startsWith("file:") === true;

const absoluteImport = (specifier: string) =>
  `imported source ${specifier} must stay relative to the registered source.`;

async function resolveLocalModule(path: string, specifier: string, sourceRoot: string) {
  if (isAbsoluteImport(specifier) === true)
    throw new ReaderConfigurationError(`${path}: ${absoluteImport(specifier)}`);
  if (specifier.startsWith(".") === false) return undefined;
  const candidate = resolve(dirname(path), specifier);
  const possibilities =
    extname(candidate) === ""
      ? [
          candidate,
          ...moduleExtensions.map((extension) => `${candidate}${extension}`),
          ...assetExtensions.map((extension) => `${candidate}${extension}`),
          ...moduleExtensions.map((extension) => resolve(candidate, `index${extension}`)),
        ]
      : [candidate];
  for (const possibility of possibilities) {
    try {
      const actual = await realpath(possibility);
      if (inside(sourceRoot, actual) === false) {
        throw new ReaderConfigurationError(outsideSource(`${path}: imported source ${specifier}`));
      }
      return actual;
    } catch (error) {
      if (error instanceof ReaderConfigurationError) throw error;
    }
  }
  throw new ReaderConfigurationError(`${path}: imported source ${specifier} cannot be read.`);
}

/** Transpiler loaders by module extension; any other module is plain JavaScript. */
const transpilerLoaders: Readonly<Record<string, "ts" | "tsx" | "jsx">> = {
  ".ts": "ts",
  ".tsx": "tsx",
  ".jsx": "jsx",
};

function importedSpecifiers(path: string, source: string) {
  const loader = transpilerLoaders[extname(path)] ?? "js";
  try {
    return scanImports(source, loader);
  } catch {
    // A module that does not parse has no import to follow; the browser build check that runs
    // next reports its error by file and line, where this scan would name neither.
    return [];
  }
}

function cssSpecifiers(source: string) {
  const imports = [...source.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/g)].map(
    (match) => match[1] ?? "",
  );
  const assets = [...source.matchAll(/url\(\s*["']?([^\s)'";]+)["']?\s*\)/g)].map(
    (match) => match[1] ?? "",
  );
  return [...imports, ...assets].filter((specifier) => specifier.startsWith(".") === true);
}

/** Follows the relative imports of a module, and fails on one the source does not hold. */
async function followImports(
  path: string,
  sourceRoot: string,
  seen: ReadonlySet<string>,
): Promise<void> {
  const extension = extname(path);
  const imports =
    extension === ".css"
      ? cssSpecifiers
      : moduleExtensions.includes(extension) === true && extension !== ".json"
        ? (source: string) => importedSpecifiers(path, source)
        : undefined;
  if (seen.has(path) === true || imports === undefined) return;
  const visited = new Set([...seen, path]);
  await allInOrder(
    imports(await readFile(path, "utf8")).map(async (specifier) => {
      const imported = await resolveLocalModule(path, specifier, sourceRoot);
      if (imported !== undefined) await followImports(imported, sourceRoot, visited);
    }),
  );
}

/**
 * The npm packages of which every page and source module takes the reader's installed copy: a second
 * copy of React would break it. React DOM is among them so a source component can use a portal.
 */
export const sharedPackages = ["react", "react-dom", "@mdx-js/react"] as const;

/** Packages the reader provides to documents and source modules, so a source installs none of them. */
const providedPackages = [...sharedPackages, "@tackup/docs", "@rspress/core"] as const;
const providedExternals = providedPackages.flatMap((name) => [name, `${name}/*`]);

const isProvided = (specifier: string) =>
  providedPackages.some((name) => specifier === name || specifier.startsWith(`${name}/`));

/** Compiles one module for the browser, and fails with the compiler's messages. */
async function compiles(path: string): Promise<void> {
  const { success, messages } = await checkBrowserBuild(path, providedExternals);
  if (success === false)
    throw new ReaderConfigurationError(
      messages.join("\n") || "Source component compilation failed.",
    );
}

/** Whether this run has what an import check needs. */
export const canCheckImports = (): boolean => readerPackages.loader() !== undefined;

/**
 * Fails when a module, or one it imports, cannot be loaded in the browser: a source module, or a
 * module a document imports.
 */
export async function checkModule(path: string, sourceRoot: string): Promise<void> {
  if (canCheckImports() === false) return;
  await followImports(path, sourceRoot, new Set());
  await compiles(path);
}

/**
 * The import check of one corpus load: it takes the imports of one page and its fragments, and
 * fails with the first, in their order, that the reader cannot load. A module or a package that
 * many pages import is checked once.
 */
export function createImportCheck(sourceRoot: string) {
  const active = canCheckImports();
  const resolvePackage = packageResolver();
  const checked = new Map<string, Promise<void>>();
  const once = (path: string, check: () => Promise<void>) => {
    const known = checked.get(path);
    if (known !== undefined) return known;
    const checking = check();
    checked.set(path, checking);
    return checking;
  };
  const check = async (entry: ModuleImport) => {
    const { file, specifier, module } = entry;
    if (isAbsoluteImport(specifier) === true)
      throw new PageImportError(entry, absoluteImport(specifier));
    const found =
      module ??
      (await resolvePackage(specifier, file).catch(() => {
        throw new PageImportError(
          entry,
          `imported package ${specifier} cannot be resolved from its source.`,
        );
      }));
    await once(found, () =>
      module === undefined ? compiles(found) : checkModule(found, sourceRoot),
    ).catch((error: unknown) => {
      throw unusableImport(entry, error);
    });
  };
  return async (imports: readonly ModuleImport[]): Promise<void> => {
    if (active === false) return;
    await allInOrder(imports.filter(({ specifier }) => isProvided(specifier) === false).map(check));
  };
}
