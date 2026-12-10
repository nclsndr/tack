import { parse } from "@babel/parser";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** A node of the parsed syntax tree, with only the fields its import shapes use. */
type SyntaxNode = {
  readonly type: string;
  readonly value?: unknown;
  readonly source?: unknown;
  readonly argument?: unknown;
  readonly callee?: unknown;
  readonly arguments?: unknown;
  readonly name?: unknown;
  readonly expression?: unknown;
  readonly expressions?: unknown;
  readonly quasis?: unknown;
};

const isNode = (value: unknown): value is SyntaxNode =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "type") === "string";

/** The text of a string literal, or of a template with no placeholder; `undefined` for anything else. */
const literalText = (value: unknown) => {
  if (isNode(value) === false) return undefined;
  if (value.type === "StringLiteral" && typeof value.value === "string") return value.value;
  if (value.type !== "TemplateLiteral" || Array.isArray(value.expressions) === false)
    return undefined;
  if (value.expressions.length !== 0 || Array.isArray(value.quasis) === false) return undefined;
  const [quasi] = value.quasis;
  const cooked =
    isNode(quasi) === true && typeof quasi.value === "object" && quasi.value !== null
      ? Reflect.get(quasi.value, "cooked")
      : undefined;
  return typeof cooked === "string" ? cooked : undefined;
};

/** Whether a call is `import(...)` or `require(...)`. */
const loadsModule = (callee: unknown) =>
  isNode(callee) === true &&
  (callee.type === "Import" || (callee.type === "Identifier" && callee.name === "require"));

/** The module a node names when it is an import shape, or `undefined`. */
const specifierOf = (node: SyntaxNode) => {
  switch (node.type) {
    case "ImportDeclaration":
    case "ExportNamedDeclaration":
    case "ExportAllDeclaration":
    case "ImportExpression":
    case "TSImportType":
      return literalText(node.source) ?? literalText(node.argument);
    case "TSExternalModuleReference":
      return literalText(node.expression);
    case "CallExpression":
      return loadsModule(node.callee) === true && Array.isArray(node.arguments) === true
        ? literalText(node.arguments[0])
        : undefined;
    default:
      return undefined;
  }
};

/** Every module specifier under a node, in source order. */
const specifiersUnder = (value: unknown): ReadonlyArray<string> => {
  if (Array.isArray(value) === true) return value.flatMap(specifiersUnder);
  if (isNode(value) === false) return [];
  const own = specifierOf(value);
  return [
    ...(own === undefined ? [] : [own]),
    ...Object.entries(value)
      .filter(([key]) => key !== "loc" && key !== "leadingComments" && key !== "trailingComments")
      .flatMap(([, child]) => specifiersUnder(child)),
  ];
};

/** The source files under a folder, at any depth, without installed packages, build output or dot folders. */
export const sourceFilesUnder = (directory: string): ReadonlyArray<string> =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory() === true)
      return entry.name === "node_modules" ||
        entry.name === "dist" ||
        entry.name.startsWith(".") === true
        ? []
        : sourceFilesUnder(path);
    return /\.(?:ts|tsx|mts|mjs)$/.test(entry.name) === true ? [path] : [];
  });

/** Whether a path names a test or the test support beside a module. */
const isTestFile = (path: string) => /\.test(?:-support)?\.tsx?$/.test(path) === true;

/** Whether a path is a production module: TypeScript, and no declaration file, test or test support. */
export const isProductionModule = (path: string) =>
  /\.tsx?$/.test(path) === true && path.endsWith(".d.ts") === false && isTestFile(path) === false;

/**
 * Whether a file is test code: a test, test support beside a module, or any file under a `test/`
 * folder, such as the CLI kit or the root `test/` workspace.
 *
 * @param path A path from the repository root, with `/` separators.
 */
export const isTestCode = (path: string) =>
  isTestFile(path) === true || /(?:^|\/)test\//.test(path) === true;

/** The production modules under a folder, at any depth: tests and test support left out. */
export const productionModulesUnder = (directory: string) =>
  sourceFilesUnder(directory).filter(isProductionModule);

const cache = new Map<string, ReadonlyArray<string>>();

/**
 * Every module specifier one TypeScript file names: static imports and re-exports, type-only ones
 * included, `import("...")` and `require("...")` calls, `import x = require("...")` and
 * `import("...")` types. Text that only looks like an import, inside a string or a comment, is not
 * one.
 *
 * @param path An absolute path to a `.ts`, `.tsx`, `.mts` or `.mjs` file; each file is parsed once.
 */
export const importsOf = (path: string) => {
  const known = cache.get(path);
  if (known !== undefined) return known;
  const program = parse(readFileSync(path, "utf8"), {
    sourceType: "module",
    plugins: path.endsWith(".tsx") === true ? ["typescript", "jsx"] : ["typescript"],
  }).program;
  const specifiers = specifiersUnder(program.body);
  cache.set(path, specifiers);
  return specifiers;
};
