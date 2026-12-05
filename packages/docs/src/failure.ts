/**
 * A saved file the reader cannot compile, told the same way by the engine and the browser: which
 * file, which line of it, and what failed. While one fails, the reader shows no saved change to any
 * page: Rspack applies a hot update only once the whole compile succeeds.
 */

/** A compile error as Rspack reports it, by the fields the reader reads. */
export type CompileError = {
  readonly message: string;
  readonly moduleIdentifier?: string | undefined;
  readonly loc?: string | undefined;
};

/** Where a saved file fails and why. */
export type SourceFailure = {
  /** The file's absolute path, when the error names one. */
  readonly file?: string | undefined;
  /** The one-based line in that file, when it can be told. */
  readonly line?: number | undefined;
  /** What failed, in one line, without the paths of this machine. */
  readonly summary: string;
};

// oxlint-disable-next-line no-control-regex -- Terminal color codes are control characters.
const colors = /\u001b\[[0-9;]*m/g;

/** The file a module identifier names: its last request, without loaders and query. */
function moduleFile(identifier: string | undefined): string | undefined {
  const resource = identifier?.split("!").at(-1)?.split("?")[0];
  return resource !== undefined && /^(?:\/|[A-Za-z]:[\\/])/.test(resource) ? resource : undefined;
}

/** The first line that says what failed, without Rspack's framing and the folder it searched. */
function summaryOf(message: string): string {
  const lines = message
    .replace(colors, "")
    .split("\n")
    .map((line) => line.trim());
  const marked = lines.find((line) => line.startsWith("×"));
  const first =
    marked ?? lines.find((line) => line !== "" && line.startsWith("ERROR in") === false);
  return (first ?? message.trim())
    .replace(/^×\s*/, "")
    .replace(/(Can't resolve '[^']+') in '[^']*'/, "$1")
    .trim();
}

/**
 * The line of the saved file an error is about. Rspack locates an error in the module it compiled,
 * which for a page is the JavaScript its MDX became; so a missing import is found by its request in
 * the saved text, an MDX error by the position the MDX compiler gives, and only a script's own
 * location is taken as is.
 */
function lineOf(error: CompileError, file: string, text: string | undefined): number | undefined {
  const request = /Can't resolve '([^']+)'/.exec(error.message)?.[1];
  if (request !== undefined && text !== undefined) {
    const index = text.split(/\r?\n/).findIndex((line) => line.includes(request));
    if (index >= 0) return index + 1;
  }
  if (/\.mdx?$/.test(file)) {
    const position = /\((\d+):\d+(?:-\d+:\d+)?\)/.exec(error.message)?.[1];
    return position === undefined ? undefined : Number(position);
  }
  const located = /^(\d+):/.exec(error.loc ?? "")?.[1];
  return located === undefined ? undefined : Number(located);
}

/**
 * The failure a failed compile shows: its first error, by file and saved line.
 * @param source - Reads a saved file's text, or `undefined` when it cannot.
 */
export function compileFailure(
  errors: readonly CompileError[],
  source: (path: string) => string | undefined,
): SourceFailure {
  const [error] = errors;
  if (error === undefined) return { summary: "The reader could not compile a saved file." };
  const file = moduleFile(error.moduleIdentifier);
  const summary = summaryOf(error.message);
  if (file === undefined) return { summary };
  return { file, line: lineOf(error, file, source(file)), summary };
}

/**
 * The status text of a failure: `file:line: summary` on its first line, as the browser reads it
 * back with {@link parseFailure}, then the full report.
 */
export function failureText(failure: SourceFailure, details = ""): string {
  const where =
    failure.file === undefined
      ? ""
      : `${failure.file}${failure.line === undefined ? "" : `:${failure.line}`}: `;
  return `${where}${failure.summary}${details === "" ? "" : `\n\n${details}`}`;
}

/** Reads back a failure from its status text; text another way names no file. */
export function parseFailure(text: string): SourceFailure {
  const first = text.trim().replace(/\n[\s\S]*$/, "");
  const located = /^((?:\/|[A-Za-z]:[\\/]).+?\.[A-Za-z0-9]+)(?::(\d+))?: (?=.)/.exec(first);
  if (located === null) return { summary: first };
  const [prefix, file, line] = located;
  return {
    file,
    ...(line === undefined ? {} : { line: Number(line) }),
    summary: first.slice(prefix.length),
  };
}

/** The last segment of a path, with either separator. */
export function fileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}

/** Where a failure is, as the reader names it: `file:line`, the file alone, or `""` for neither. */
export function failurePlace({ file, line }: SourceFailure): string {
  if (file === undefined) return "";
  return line === undefined ? fileName(file) : `${fileName(file)}:${line}`;
}
