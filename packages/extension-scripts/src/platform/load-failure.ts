import { readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { type ErrorLocation, locationText, type ScriptErrorReport } from "@tackup/definitions";
import { describeError, sourceLine, type ReportContext } from "./error-report.ts";
import { pathInside } from "./source-path.ts";

/** Why a script module could not load: its outcome code, its message and its error report. */
export type LoadFailure = {
  readonly code: "dependency_unavailable" | "module_load_failed";
  readonly message: string;
  readonly report: ScriptErrorReport;
};

/** A file as the author knows it: relative to the source when it is inside, otherwise as given. */
const shownFile = (path: string, sourcePath: string) =>
  (pathInside(sourcePath, path) ?? path).split(sep).join("/");

/** The text of a property of a thrown value, when it has that text. */
const textOf = (value: unknown, key: string): string | undefined => {
  const property: unknown =
    typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
  return typeof property === "string" ? property : undefined;
};

/** One syntax error: its message, and where the parser stopped, with that line when known. */
type SyntaxProblem = {
  readonly message: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly lineText?: string;
};

/** Node's transform error from the TypeScript loader: `Error transforming FILE: MESSAGE (L:C)`. */
const transformPattern = /^Error transforming (.+?): (.*) \((\d+):(\d+)\)$/s;

/** A syntax error from Bun's build message, with its `position`, or Node's transform error. */
const syntaxProblemOf = (value: unknown): SyntaxProblem | undefined => {
  const message = textOf(value, "message");
  if (message === undefined) return undefined;
  const position: unknown =
    typeof value === "object" && value !== null ? Reflect.get(value, "position") : undefined;
  if (typeof position === "object" && position !== null) {
    const file = textOf(position, "file");
    const line: unknown = Reflect.get(position, "line");
    const column: unknown = Reflect.get(position, "column");
    const lineText = textOf(position, "lineText");
    return file !== undefined && typeof line === "number" && typeof column === "number"
      ? { message, file, line, column, ...(lineText === undefined ? {} : { lineText }) }
      : undefined;
  }
  const transform = transformPattern.exec(message);
  if (transform === null) return undefined;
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

/** An import that resolves to nothing: the import as written, its file, and whether a package. */
const missingImportOf = (error: unknown) => {
  const match = missingPattern.exec(textOf(error, "message") ?? "");
  if (match === null) return undefined;
  const [, kind = "", named = "", from = ""] = match;
  const referrer = from.startsWith("file://") ? fileURLToPath(from) : from;
  // Bun names the import as written; Node names a missing file by the path it resolved to.
  const relativeToReferrer = relative(dirname(referrer), named).split(sep).join("/");
  const written =
    textOf(error, "specifier") ??
    (isAbsolute(named) === false
      ? named
      : relativeToReferrer.startsWith("../")
        ? relativeToReferrer
        : `./${relativeToReferrer}`);
  const inPackage =
    kind === "package" ||
    /^[./]/.test(written) === false ||
    written.split("/").includes("node_modules") === true;
  return { written, referrer, inPackage };
};

/** The package a bare import or a path inside `node_modules` names: `left-pad`, `@scope/name`. */
const packageOf = (written: string) => {
  const parts = written.split("/");
  const [first = "", second] = parts.slice(parts.lastIndexOf("node_modules") + 1);
  return first.startsWith("@") === true && second !== undefined ? `${first}/${second}` : first;
};

/** Where a file imports a specifier: the first line that names it in quotes. */
const importLocation = (
  referrer: string,
  written: string,
  { sourcePath }: ReportContext,
): ErrorLocation | undefined => {
  try {
    const lines = readFileSync(referrer, "utf8").split("\n");
    const quoted = [`"${written}"`, `'${written}'`];
    const index = lines.findIndex((line) => quoted.some((text) => line.includes(text)));
    const line = lines[index];
    if (line === undefined) return undefined;
    return {
      file: shownFile(referrer, sourcePath),
      line: index + 1,
      column: Math.max(...quoted.map((text) => line.indexOf(text))) + 1,
    };
  } catch {
    return undefined;
  }
};

/** A report of one error at a location, with the source line there, scrubbed. */
const locatedReport = (
  name: string,
  message: string,
  location: ErrorLocation | undefined,
  context: ReportContext,
  source = location === undefined ? undefined : sourceLine(location, context),
): ScriptErrorReport => ({
  name,
  message: context.scrub(message),
  ...(location === undefined ? {} : { location }),
  ...(source === undefined ? {} : { source: context.scrub(source) }),
});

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

/** A report's message opened by the place it is about: its location, or else a file it names. */
const placed = (report: ScriptErrorReport, file?: string) => {
  const place = report.location === undefined ? file : locationText(report.location);
  return place === undefined ? report.message : `${place}: ${report.message}`;
};

/**
 * Says why a script module could not load, in the author's terms. A package the source has not
 * installed is `dependency_unavailable` and names the package; a missing file the script imports is
 * `module_load_failed` and names the import as written; a syntax error and an error thrown at the
 * module's top level are `module_load_failed` too. Each message opens with the place it is about,
 * and the report carries that place with its source line.
 */
export const describeLoadFailure = (error: unknown, context: ReportContext): LoadFailure => {
  const missing = missingImportOf(error);
  if (missing !== undefined) {
    const from = shownFile(missing.referrer, context.sourcePath);
    const report = locatedReport(
      "Error",
      missing.inPackage === true
        ? `The package '${packageOf(missing.written)}' is not installed in the source. Install the source's dependencies before running it.`
        : `Cannot find '${missing.written}', which this file imports. Check the path, or add the file.`,
      importLocation(missing.referrer, missing.written, context),
      context,
    );
    return {
      code: missing.inPackage === true ? "dependency_unavailable" : "module_load_failed",
      message: placed(report, from),
      report,
    };
  }
  const syntax = syntaxProblemsOf(error);
  if (syntax !== undefined) {
    const report = syntaxReport(syntax.first, context);
    return {
      code: "module_load_failed",
      message: placed(report),
      report:
        syntax.rest.length === 0
          ? report
          : { ...report, errors: syntax.rest.map((problem) => syntaxReport(problem, context)) },
    };
  }
  const report = describeError(error, context);
  return { code: "module_load_failed", message: placed(report), report };
};
