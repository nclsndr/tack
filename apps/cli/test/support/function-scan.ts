import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parse } from "@babel/parser";
import { repositoryRoot } from "./paths.ts";

/**
 * One named function of a production module: a declaration, or a variable that holds an arrow or
 * function expression, bare or passed to `Effect.fn`, `Effect.fnUntraced` or `Effect.gen`.
 */
export type ScannedFunction = {
  readonly name: string;
  /** Repository-relative path, with `/` separators. */
  readonly file: string;
  readonly line: number;
  readonly exported: boolean;
  /** The body without comments or whitespace, each reference to a plain parameter renamed by position. */
  readonly body: string;
};

type SyntaxNode = { readonly type: string; readonly [key: string]: unknown };
type Range = { readonly start: number; readonly end: number };
/** A replacement of one range of the source text. */
type Edit = Range & { readonly text: string };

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

/** Each child node with the key it sits under; locations and attached comments left out. */
const childEntries = (node: SyntaxNode): ReadonlyArray<readonly [string, SyntaxNode]> =>
  Object.entries(node)
    .filter(([key]) => key !== "loc" && key !== "leadingComments" && key !== "trailingComments")
    .flatMap(([key, value]) =>
      (Array.isArray(value) === true ? value : [value])
        .filter(isSyntaxNode)
        .map((child) => [key, child] as const),
    );

const childNodes = (node: SyntaxNode): ReadonlyArray<SyntaxNode> =>
  childEntries(node).map(([, child]) => child);

const wrappers = new Set(["TSAsExpression", "TSSatisfiesExpression", "ParenthesizedExpression"]);
const effectConstructors = new Set(["fn", "fnUntraced", "gen"]);

/** Whether a callee is `Effect.fn`, `Effect.fnUntraced` or `Effect.gen`, or a call of one: `Effect.fn("name")`. */
const isEffectConstructor = (callee: unknown): boolean =>
  isSyntaxNode(callee) === true &&
  ((callee.type === "MemberExpression" &&
    identifierName(callee["object"]) === "Effect" &&
    effectConstructors.has(identifierName(callee["property"]) ?? "") === true) ||
    (callee.type === "CallExpression" && isEffectConstructor(callee["callee"]) === true));

/** The function a variable holds: under any `as`, `satisfies` or parentheses, or passed to an Effect constructor. */
const functionOf = (init: unknown): SyntaxNode | undefined => {
  if (isSyntaxNode(init) === false) return undefined;
  if (wrappers.has(init.type) === true) return functionOf(init["expression"]);
  if (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") return init;
  return init.type === "CallExpression" &&
    isEffectConstructor(init["callee"]) === true &&
    Array.isArray(init["arguments"]) === true
    ? init["arguments"].map(functionOf).find((fn) => fn !== undefined)
    : undefined;
};

const memberTypes = new Set(["MemberExpression", "OptionalMemberExpression"]);
const keyedTypes = new Set(["ObjectProperty", "ObjectMethod", "ClassProperty", "ClassMethod"]);

/** Whether the child under `key` is a property name, such as `name` in `item.name`, not a reference. */
const isPropertyName = (node: SyntaxNode, key: string) =>
  node["computed"] !== true &&
  ((key === "property" && memberTypes.has(node.type) === true) ||
    (key === "key" && keyedTypes.has(node.type) === true));

/** An edit for each reference to a parameter, which writes the parameter's position instead. */
const parameterEdits = (
  node: SyntaxNode,
  positions: ReadonlyMap<string, number>,
): ReadonlyArray<Edit> => {
  const position = positions.get(identifierName(node) ?? "");
  return position !== undefined
    ? [{ ...rangeOf(node), text: `$P${position}` }]
    : childEntries(node)
        .filter(([key]) => isPropertyName(node, key) === false)
        .flatMap(([, child]) => parameterEdits(child, positions));
};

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

/** The body text without comments or whitespace, each reference to a plain parameter renamed. */
const normalisedBody = (source: string, fn: SyntaxNode, comments: ReadonlyArray<Range>): string => {
  const body = fn["body"];
  if (isSyntaxNode(body) === false) return "";
  const range = rangeOf(body);
  const parameters = Array.isArray(fn["params"]) === true ? fn["params"].map(identifierName) : [];
  const positions = new Map(
    parameters.flatMap((name, index) => (name === undefined ? [] : [[name, index] as const])),
  );
  return [
    ...comments
      .filter((comment) => comment.start >= range.start && comment.end <= range.end)
      .map((comment) => ({ ...comment, text: "" })),
    ...parameterEdits(body, positions),
  ]
    .toSorted((left, right) => right.start - left.start)
    .reduce(
      (text, edit) =>
        text.slice(0, edit.start - range.start) + edit.text + text.slice(edit.end - range.start),
      source.slice(range.start, range.end),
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
