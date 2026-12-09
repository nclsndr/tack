import { readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, sep } from "node:path";
import {
  errorReportLimits,
  type ErrorLocation,
  locationText,
  type ScriptErrorReport,
} from "@tackup/definitions";
import {
  describeError,
  sourceLine,
  sourceText,
  textProperty,
  type ReportContext,
} from "./error-report.ts";
import type { WorkerFailure } from "./protocol.ts";
import { pathInside, pathOfPlace } from "./source-path.ts";

/** Why a script module could not load: its outcome code, its message and its error report. */
export type LoadFailure = {
  readonly code: Extract<WorkerFailure["code"], "dependency_unavailable" | "module_load_failed">;
  readonly message: string;
  readonly report: ScriptErrorReport;
};

/** A file as the author knows it: relative to the source when it is inside, otherwise as given. */
const shownFile = (path: string, sourcePath: string) => pathInside(sourcePath, path) ?? path;

/** One syntax error: its message, and where the parser stopped, with that line when known. */
type SyntaxProblem = {
  readonly message: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly lineText?: string;
};

/** Node's transform error from Tack's TypeScript loader: `Error transforming FILE: MESSAGE (L:C)`. */
const transformPattern = /^Error transforming (.+?): (.*) \((\d+):(\d+)\)$/s;

/**
 * A syntax error, from Bun's `BuildMessage` and its `position`, or from the `SyntaxError` with a
 * `loc` that Node's loader throws; never from an error a script threw with the same words.
 */
const syntaxProblemOf = (value: unknown): SyntaxProblem | undefined => {
  const message = textProperty(value, "message");
  const name = textProperty(value, "name");
  if (message === undefined || typeof value !== "object" || value === null) return undefined;
  const position: unknown = Reflect.get(value, "position");
  if (name === "BuildMessage" && typeof position === "object" && position !== null) {
    const file = textProperty(position, "file");
    const line: unknown = Reflect.get(position, "line");
    const column: unknown = Reflect.get(position, "column");
    const lineText = textProperty(position, "lineText");
    return file !== undefined && typeof line === "number" && typeof column === "number"
      ? { message, file, line, column, ...(lineText === undefined ? {} : { lineText }) }
      : undefined;
  }
  const transform = name === "SyntaxError" ? transformPattern.exec(message) : null;
  if (transform === null || typeof Reflect.get(value, "loc") !== "object") return undefined;
  const [, file = "", text = "", line = "", column = ""] = transform;
  return { message: text, file, line: Number(line), column: Number(column) };
};

/** The syntax errors of a load failure, its own or an aggregate's, when every one is a syntax error. */
const syntaxProblemsOf = (error: unknown) => {
  const items: ReadonlyArray<unknown> = error instanceof AggregateError ? error.errors : [error];
  const problems = items.map(syntaxProblemOf);
  const [first, ...rest] = problems;
  return first === undefined || rest.some((problem) => problem === undefined)
    ? undefined
    : { first, rest: rest.filter((problem) => problem !== undefined) };
};

/** Node's and Bun's message for an import that resolves to nothing. */
const missingPattern = /^Cannot find (module|package) '(.+?)' imported from (.+)$/s;

/**
 * An import that resolves to nothing, from Bun's `ResolveMessage` or Node's `ERR_MODULE_NOT_FOUND`:
 * the importing file, and the import as written when the runtime names it, or else the start of it
 * (Node names a missing package, not the path inside it) or the file it resolved to.
 */
const missingImportOf = (error: unknown) => {
  const marked =
    textProperty(error, "name") === "ResolveMessage" ||
    textProperty(error, "code") === "ERR_MODULE_NOT_FOUND";
  const match = marked === true ? missingPattern.exec(textProperty(error, "message") ?? "") : null;
  if (match === null) return undefined;
  const [, kind = "", named = "", from = ""] = match;
  const referrer = pathOfPlace(from);
  const specifier = textProperty(error, "specifier");
  if (specifier !== undefined) return { kind, referrer, written: specifier, resolved: undefined };
  if (isAbsolute(named) === false) return { kind, referrer, written: named, resolved: undefined };
  // A path inside an installed package resolves under `node_modules`: the import named the rest.
  const parts = named.split(sep);
  const packaged = parts.lastIndexOf("node_modules");
  if (packaged !== -1)
    return {
      kind,
      referrer,
      written: parts.slice(packaged + 1).join("/"),
      resolved: undefined,
    };
  const fromReferrer = relative(dirname(referrer), named).split(sep).join("/");
  return {
    kind,
    referrer,
    written: fromReferrer.startsWith("../") ? fromReferrer : `./${fromReferrer}`,
    resolved: named,
  };
};

/** The package a bare import names: `left-pad`, `@scope/name`. */
const packageOf = (written: string) => {
  const [first = "", second] = written.split("/");
  return first.startsWith("@") === true && second !== undefined ? `${first}/${second}` : first;
};

const escaped = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Where a file imports a specifier: the first import, export or require line that names it in
 * quotes, or names a path that starts with it when `orBelow` (a package and a path inside it).
 */
const importLocation = (
  referrer: string,
  written: string,
  orBelow: boolean,
  { sourcePath }: ReportContext,
): ErrorLocation | undefined => {
  const quoted = new RegExp(
    `(["'])${escaped(written)}${orBelow === true ? "(?:/[^\"']*)?" : ""}\\1`,
  );
  try {
    const lines = readFileSync(referrer, "utf8").split("\n");
    const index = lines.findIndex(
      (line) => /\b(?:import|export|require)\b/.test(line) === true && quoted.test(line) === true,
    );
    const match = quoted.exec(lines[index] ?? "");
    return match === null
      ? undefined
      : { file: shownFile(referrer, sourcePath), line: index + 1, column: match.index + 1 };
  } catch {
    return undefined;
  }
};

/** A report of one error at a location, with the source line there. */
const locatedReport = (
  name: string,
  message: string,
  location: ErrorLocation | undefined,
  context: ReportContext,
  lineText?: string,
): ScriptErrorReport => {
  const source =
    lineText !== undefined
      ? sourceText(lineText, context.scrub)
      : location === undefined
        ? undefined
        : sourceLine(location, context);
  return {
    name,
    message: context.scrub(message),
    ...(location === undefined ? {} : { location }),
    ...(source === undefined ? {} : { source }),
  };
};

/** A syntax problem as a report, its file relative to the source. */
const syntaxReport = (problem: SyntaxProblem, context: ReportContext) =>
  locatedReport(
    "SyntaxError",
    problem.message,
    {
      file: shownFile(problem.file, context.sourcePath),
      line: problem.line,
      column: problem.column,
    },
    context,
    problem.lineText,
  );

/** A report's message opened by its location, or else by a file it names. */
const withLocation = (report: ScriptErrorReport, file?: string) => {
  const opening = report.location === undefined ? file : locationText(report.location);
  return opening === undefined ? report.message : `${opening}: ${report.message}`;
};

/** The failure of an import that resolves to nothing, in the author's terms. */
const missingImportFailure = (
  missing: NonNullable<ReturnType<typeof missingImportOf>>,
  context: ReportContext,
): LoadFailure => {
  const bare = /^[./#]/.test(missing.written) === false && isAbsolute(missing.written) === false;
  const notInstalled = missing.kind === "package" && bare === true;
  const location = importLocation(missing.referrer, missing.written, notInstalled, context);
  // Node names a missing file by the path it resolved to: when that is not how the script wrote
  // it, as through `#imports`, the report names the file instead.
  const named =
    missing.resolved !== undefined && location === undefined
      ? shownFile(missing.resolved, context.sourcePath)
      : missing.written;
  const report = locatedReport(
    "Error",
    notInstalled === true
      ? `The package '${packageOf(missing.written)}' is not installed in the source. Install the source's dependencies before running it.`
      : bare === true
        ? `Cannot find '${named}', which this file imports, in its package. Check the path inside the package.`
        : `Cannot find '${named}', which this file imports. Check the path, or add the file.`,
    location,
    context,
  );
  return {
    code: notInstalled === true ? "dependency_unavailable" : "module_load_failed",
    message: withLocation(report, shownFile(missing.referrer, context.sourcePath)),
    report,
  };
};

/**
 * Says why a script module could not load, in the author's terms. A package the source has not
 * installed is `dependency_unavailable` and names the package; a missing file the script imports is
 * `module_load_failed` and names the import as written; a syntax error and an error thrown at the
 * module's top level are `module_load_failed` too. Each message opens with its location, and the
 * report carries that location with its source line.
 */
export const describeLoadFailure = (error: unknown, context: ReportContext): LoadFailure => {
  const missing = missingImportOf(error);
  if (missing !== undefined) return missingImportFailure(missing, context);
  const syntax = syntaxProblemsOf(error);
  if (syntax !== undefined) {
    const report = syntaxReport(syntax.first, context);
    const errors = syntax.rest
      .slice(0, errorReportLimits.errors)
      .map((problem) => syntaxReport(problem, context));
    return {
      code: "module_load_failed",
      message: withLocation(report),
      report: errors.length === 0 ? report : { ...report, errors },
    };
  }
  const report = describeError(error, context);
  return { code: "module_load_failed", message: withLocation(report), report };
};
