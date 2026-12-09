import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { describeLoadFailure } from "./load-failure.ts";

// Written before the tables below are built, as they name files under it.
const root = realpathSync(mkdtempSync(join(tmpdir(), "tack-load-failure-")));
mkdirSync(join(root, "scripts"), { recursive: true });
writeFileSync(
  join(root, "scripts/bad-import.ts"),
  [
    'import { defineScript } from "@tackup/cli";',
    'import { helper } from "./lib/missing-helper";',
    "import pad from 'left-pad-not-installed';",
    'import "@scope/tool/sub";',
  ].join("\n"),
);
writeFileSync(join(root, "scripts/syntax.ts"), "export const a = 1;\nconst value = { name: ; };\n");
afterAll(() => rmSync(root, { recursive: true, force: true }));

const context = () => ({ sourcePath: root, scrub: (text: string) => text });
const file = (path: string) => join(root, path);
/** Bun's error for a module that does not parse. */
const buildMessage = (message: string, line: number, column: number, lineText?: string) => ({
  name: "BuildMessage",
  message,
  position: {
    file: file("scripts/syntax.ts"),
    line,
    column,
    ...(lineText === undefined ? {} : { lineText }),
  },
});
/** Bun's error for an import that resolves to nothing. */
const resolveMessage = (specifier: string, kind: "module" | "package") =>
  Object.assign(
    new Error(`Cannot find ${kind} '${specifier}' imported from ${file("scripts/bad-import.ts")}`),
    { name: "ResolveMessage", specifier, referrer: file("scripts/bad-import.ts") },
  );
/** Node's error for an import that resolves to nothing. */
const nodeMissing = (
  named: string,
  kind: "module" | "package",
  from = file("scripts/bad-import.ts"),
) =>
  Object.assign(new Error(`Cannot find ${kind} '${named}' imported from ${from}`), {
    code: "ERR_MODULE_NOT_FOUND",
  });

describe("describing why a script module could not load", () => {
  it.each([
    ["on Bun", resolveMessage("./lib/missing-helper", "module")],
    [
      "on Node, from the path it resolved",
      nodeMissing(file("scripts/lib/missing-helper"), "module"),
    ],
    [
      "on Node, from a file URL",
      nodeMissing(
        file("scripts/lib/missing-helper"),
        "module",
        pathToFileURL(file("scripts/bad-import.ts")).href,
      ),
    ],
  ])("names a missing file by its import as written %s", (_runtime, error) => {
    expect(describeLoadFailure(error, context())).toEqual({
      code: "module_load_failed",
      message:
        "scripts/bad-import.ts:2:24: Cannot find './lib/missing-helper', which this file imports. Check the path, or add the file.",
      report: {
        name: "Error",
        message:
          "Cannot find './lib/missing-helper', which this file imports. Check the path, or add the file.",
        location: { file: "scripts/bad-import.ts", line: 2, column: 24 },
        source: 'import { helper } from "./lib/missing-helper";',
      },
    });
  });

  it.each([
    [
      "on Bun",
      resolveMessage("left-pad-not-installed", "package"),
      "left-pad-not-installed",
      "3:17",
    ],
    ["on Node", nodeMissing("left-pad-not-installed", "package"), "left-pad-not-installed", "3:17"],
    ["by its scope", resolveMessage("@scope/tool/sub", "module"), "@scope/tool", "4:8"],
    [
      "inside node_modules on Node",
      nodeMissing(file("node_modules/@scope/tool/sub"), "module"),
      "@scope/tool",
      undefined,
    ],
  ])("names a package that is not installed %s", (_case, error, named, place) => {
    const failure = describeLoadFailure(error, context());

    expect(failure.code).toBe("dependency_unavailable");
    expect(failure.message).toBe(
      `scripts/bad-import.ts${place === undefined ? "" : `:${place}`}: The package '${named}' is not installed in the source. Install the source's dependencies before running it.`,
    );
  });

  it("names the importing file when it cannot be read", () => {
    const failure = describeLoadFailure(
      nodeMissing("left-pad", "package", file("scripts/gone.ts")),
      context(),
    );

    expect(failure.message).toBe(
      "scripts/gone.ts: The package 'left-pad' is not installed in the source. Install the source's dependencies before running it.",
    );
    expect(failure.report.location).toBeUndefined();
  });

  it.each([
    ["Bun's build message", buildMessage("Unexpected ;", 2, 23, "const value = { name: ; };")],
    [
      "Node's transform error",
      Object.assign(
        new SyntaxError(`Error transforming ${file("scripts/syntax.ts")}: Unexpected ; (2:23)`),
        { loc: { line: 2, column: 23 } },
      ),
    ],
  ])("places a syntax error from %s", (_case, error) => {
    expect(describeLoadFailure(error, context())).toEqual({
      code: "module_load_failed",
      message: "scripts/syntax.ts:2:23: Unexpected ;",
      report: {
        name: "SyntaxError",
        message: "Unexpected ;",
        location: { file: "scripts/syntax.ts", line: 2, column: 23 },
        source: "const value = { name: ; };",
      },
    });
  });

  it("keeps every syntax error of an aggregate, the first one in the message", () => {
    const failure = describeLoadFailure(
      new AggregateError(
        [buildMessage("Unexpected ;", 2, 23), buildMessage("Expected }", 2, 26)],
        "2 errors building",
      ),
      context(),
    );

    expect(failure.message).toBe("scripts/syntax.ts:2:23: Unexpected ;");
    expect(failure.report.errors).toEqual([
      expect.objectContaining({
        message: "Expected }",
        location: expect.objectContaining({ column: 26 }),
      }),
    ]);
  });

  it.each([
    [
      "an aggregate that is not all syntax errors",
      new AggregateError([buildMessage("x", 1, 1), new Error("other")], "mixed"),
    ],
    [
      "a position without numbers",
      { name: "BuildMessage", message: "odd", position: { file: "x" } },
    ],
  ])("reports %s as the thrown error", (_case, error) => {
    expect(describeLoadFailure(error, context()).code).toBe("module_load_failed");
  });

  it("places an error thrown at the module's top level", () => {
    const error = new SyntaxError("Expected property name or '}' in JSON");
    error.stack = [
      `SyntaxError: ${error.message}`,
      "    at JSON.parse (<anonymous>)",
      `    at ${pathToFileURL(file("scripts/syntax.ts")).href}:1:14`,
    ].join("\n");

    expect(describeLoadFailure(error, context())).toMatchObject({
      code: "module_load_failed",
      message: "scripts/syntax.ts:1:14: Expected property name or '}' in JSON",
      report: { source: "export const a = 1;" },
    });
  });

  it("keeps the message alone of a value thrown without a place", () => {
    expect(describeLoadFailure(42, context()).message).toBe(
      "The script threw 42, not an Error. Throw an Error, or call fail(message, details) to return data.",
    );
  });
});
