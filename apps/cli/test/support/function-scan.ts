import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parse } from "@babel/parser";

/** The root of this repository. */
const repositoryRoot = resolve(import.meta.dirname, "../../../..");

/** One named function of a production module: a declaration, or a variable holding an arrow or function expression. */
export type ScannedFunction = {
  readonly name: string;
  /** Repository-relative path, with `/` separators. */
  readonly file: string;
  readonly line: number;
  readonly exported: boolean;
  /** The body without comments or whitespace, its plain parameters renamed by position. */
  readonly body: string;
};

type SyntaxNode = { readonly type: string; readonly [key: string]: unknown };
type Range = { readonly start: number; readonly end: number };

const isSyntaxNode = (value: unknown): value is SyntaxNode =>
  typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";

const numberAt = (node: SyntaxNode, key: string) => {
  const value = node[key];
  return typeof value === "number" ? value : 0;
};

const rangeOf = (node: SyntaxNode): Range => ({
  start: numberAt(node, "start"),
  end: numberAt(node, "end"),
});

const lineOf = (node: SyntaxNode) => {
  const location = node["loc"];
  return typeof location === "object" &&
    location !== null &&
    "start" in location &&
    typeof location.start === "object" &&
    location.start !== null &&
    "line" in location.start &&
    typeof location.start.line === "number"
    ? location.start.line
    : 0;
};

const identifierName = (value: unknown) =>
  isSyntaxNode(value) === true && value.type === "Identifier" && typeof value["name"] === "string"
    ? value["name"]
    : undefined;

const childNodes = (node: SyntaxNode): ReadonlyArray<SyntaxNode> =>
  Object.entries(node)
    .filter(([key]) => key !== "loc" && key !== "leadingComments" && key !== "trailingComments")
    .flatMap(([, value]) => (Array.isArray(value) === true ? value : [value]))
    .filter(isSyntaxNode);

const wrappers = new Set(["TSAsExpression", "TSSatisfiesExpression", "ParenthesizedExpression"]);

/** The function a variable holds, under any `as`, `satisfies` or parentheses. */
const functionOf = (init: unknown): SyntaxNode | undefined =>
  isSyntaxNode(init) === false
    ? undefined
    : wrappers.has(init.type) === true
      ? functionOf(init["expression"])
      : init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression"
        ? init
        : undefined;

/** An identifier as a pattern: `$` is the one character it may hold that a pattern reads as syntax. */
const identifierPattern = (name: string) => new RegExp(`\\b${name.replace(/[$]/g, "\\$")}\\b`, "g");

/** The name and function of a function declaration, or of a variable that holds a function. */
const declaredFunction = (node: SyntaxNode) => {
  const name = identifierName(node["id"]);
  const fn =
    node.type === "FunctionDeclaration"
      ? node
      : node.type === "VariableDeclarator"
        ? functionOf(node["init"])
        : undefined;
  return name === undefined || fn === undefined ? undefined : { name, fn };
};

/** The body text without comments or whitespace, each plain parameter renamed to its position. */
const normalisedBody = (source: string, fn: SyntaxNode, comments: ReadonlyArray<Range>): string => {
  const body = isSyntaxNode(fn["body"]) === true ? rangeOf(fn["body"]) : { start: 0, end: 0 };
  const inside = comments
    .filter((comment) => comment.start >= body.start && comment.end <= body.end)
    .toSorted((left, right) => right.start - left.start);
  const text = inside.reduce(
    (current, comment) =>
      current.slice(0, comment.start - body.start) + current.slice(comment.end - body.start),
    source.slice(body.start, body.end),
  );
  const parameters = Array.isArray(fn["params"]) === true ? fn["params"].map(identifierName) : [];
  return parameters
    .reduce<string>(
      (current, parameter, index) =>
        parameter === undefined
          ? current
          : current.replace(identifierPattern(parameter), `$P${index}`),
      text,
    )
    .replace(/\s+/g, "");
};

/** The local names a module exports through a list, as in `export { a, b as c }`. */
const listedExports = (program: SyntaxNode): ReadonlySet<string> =>
  new Set(
    childNodes(program)
      .filter((node) => node.type === "ExportNamedDeclaration" && node["source"] === null)
      .flatMap((node) => (Array.isArray(node["specifiers"]) === true ? node["specifiers"] : []))
      .flatMap((specifier) =>
        isSyntaxNode(specifier) === true ? [identifierName(specifier["local"])] : [],
      )
      .filter((name) => name !== undefined),
  );

/**
 * Every named function of one module. A function is exported when its declaration sits directly
 * under `export`, or when a top-level `export { name }` lists it.
 */
export const functionsOf = (path: string): ReadonlyArray<ScannedFunction> => {
  const source = readFileSync(path, "utf8");
  const file = relative(repositoryRoot, path).replaceAll("\\", "/");
  const tree = parse(source, {
    sourceType: "module",
    plugins: path.endsWith("x") === true ? ["typescript", "jsx"] : ["typescript"],
  });
  const comments =
    tree.comments?.map((comment) => ({ start: comment.start ?? 0, end: comment.end ?? 0 })) ?? [];
  const program: unknown = tree.program;
  if (isSyntaxNode(program) === false) return [];
  const listed = listedExports(program);
  // A list export names a top-level declaration; a nested function of the same name stays local.
  const topLevel = new Set(
    childNodes(program).flatMap((node) =>
      node.type === "VariableDeclaration" ? childNodes(node) : [node],
    ),
  );
  const visit = (node: SyntaxNode, exported: boolean): ReadonlyArray<ScannedFunction> => {
    const declared = declaredFunction(node);
    const own =
      declared === undefined
        ? []
        : [
            {
              name: declared.name,
              file,
              line: lineOf(node),
              exported:
                exported === true ||
                (topLevel.has(node) === true && listed.has(declared.name) === true),
              body: normalisedBody(source, declared.fn, comments),
            },
          ];
    const below =
      node.type === "ExportNamedDeclaration" ||
      (exported === true && node.type === "VariableDeclaration");
    return [...own, ...childNodes(node).flatMap((child) => visit(child, below))];
  };
  return visit(program, false);
};

/** The source folders the scans read: `apps/cli/src` and the `src` of every package. */
const productionFolders = (): ReadonlyArray<string> => [
  join(repositoryRoot, "apps/cli/src"),
  ...readdirSync(join(repositoryRoot, "packages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() === true)
    .map((entry) => join(repositoryRoot, "packages", entry.name, "src"))
    .filter((folder) => existsSync(folder) === true),
];

const isProductionModule = (name: string) =>
  /\.tsx?$/.test(name) === true &&
  name.endsWith(".d.ts") === false &&
  /\.test(?:-support)?\.tsx?$/.test(name) === false;

const modulesUnder = (folder: string): ReadonlyArray<string> =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() === true
      ? entry.name === "node_modules"
        ? []
        : modulesUnder(join(folder, entry.name))
      : isProductionModule(entry.name) === true
        ? [join(folder, entry.name)]
        : [],
  );

/** Every production module of {@link productionFolders}, tests and test support left out. */
export const productionModules = (): ReadonlyArray<string> =>
  productionFolders().flatMap(modulesUnder);

const sharedFolder = join(repositoryRoot, "packages/definitions/src/shared");
const viewKitModule = join(repositoryRoot, "apps/cli/src/cli/human/view-kit.ts");

/**
 * The modules that hold the helpers every workspace or view should reuse: each module of
 * `packages/definitions/src/shared`, and each CLI module the view kit takes its helpers from.
 */
export const sharedHelperModules = (): ReadonlyArray<string> => [
  ...modulesUnder(sharedFolder),
  ...[...readFileSync(viewKitModule, "utf8").matchAll(/from\s+"(\.[^"]+)"/g)].map((match) =>
    resolve(dirname(viewKitModule), match[1] ?? ""),
  ),
];
