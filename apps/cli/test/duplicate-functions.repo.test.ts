import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareCodeUnits } from "@tackup/definitions";
import { afterAll, describe, expect, it } from "vitest";
import {
  functionsOf,
  productionModules,
  type ScannedFunction,
  sharedHelperModules,
} from "#test/support/function-scan.ts";

/**
 * The duplicates that existed when this test was added. The lists may only shrink: a fix removes its
 * entry, and the test fails on an entry that no longer matches, so a fixed duplicate cannot come back
 * unnoticed. Never add an entry for new code; reuse the existing function instead.
 */
const baselinePath = join(import.meta.dirname, "duplicate-functions.baseline.json");
type Baseline = {
  /** Each group of identical functions, as its sorted `file#name` sites. */
  readonly identical: ReadonlyArray<ReadonlyArray<string>>;
  /** Each module-local function that carries the name of a shared helper, as `file#name`. */
  readonly sharedNames: ReadonlyArray<string>;
};
const baseline: Baseline = JSON.parse(readFileSync(baselinePath, "utf8"));

/** Bodies shorter than this are one-liners such as `() => undefined`, too small to call a copy. */
const shortestBody = 30;

const site = (fn: ScannedFunction) => `${fn.file}#${fn.name}`;
const at = (fn: ScannedFunction) => `\`${fn.name}\` (${fn.file}:${fn.line})`;
const unique = (values: ReadonlyArray<string>) => [...new Set(values)].toSorted(compareCodeUnits);

/** Groups of functions with one body, found in two files or more. */
const identicalGroups = (functions: ReadonlyArray<ScannedFunction>) =>
  [
    ...Map.groupBy(
      functions.filter((fn) => fn.body.length >= shortestBody),
      (fn) => fn.body,
    ).values(),
  ].filter((group) => new Set(group.map((fn) => fn.file)).size > 1);

/** Module-local functions named like an exported helper of a shared module, with that helper. */
const sharedNameCopies = (
  functions: ReadonlyArray<ScannedFunction>,
  shared: ReadonlyArray<ScannedFunction>,
) =>
  functions.flatMap((fn) => {
    const helper = shared.find(
      (candidate) => candidate.name === fn.name && candidate.file !== fn.file,
    );
    return fn.exported === false && helper !== undefined ? [{ fn, helper }] : [];
  });

describe("the function scan", () => {
  const folder = mkdtempSync(join(tmpdir(), "function-scan-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("names each function, whether the module exports it, and its body without parameter names or comments", () => {
    const path = join(folder, "sample.ts");
    writeFileSync(
      path,
      [
        "/** Shouts. Loudly: the second sentence is left out.",
        " * @param text what to shout */",
        "export const shout = (text: string) => text.toUpperCase();",
        "export function count(items: ReadonlyArray<string>) { return items.length; }",
        "const listed = (value: number) => value + 1;",
        "const local = (other: number) => {",
        "  // a comment the body leaves out",
        "  const inner = () => other;",
        "  return other + 1;",
        "};",
        "export { listed };",
        "const nameOf = ((name: { name: string }) => name.name) as (value: unknown) => string;",
        "const load = Effect.fnUntraced(function* (path: string) { return yield* read(path); });",
      ].join("\n"),
    );

    expect(
      functionsOf(path).map(({ name, line, exported, body, summary }) => ({
        name,
        line,
        exported,
        body,
        summary,
      })),
    ).toEqual([
      { name: "shout", line: 3, exported: true, body: "$P0.toUpperCase()", summary: "Shouts." },
      { name: "count", line: 4, exported: true, body: "{return$P0.length;}", summary: undefined },
      { name: "listed", line: 5, exported: true, body: "$P0+1", summary: undefined },
      {
        name: "local",
        line: 6,
        exported: false,
        body: "{constinner=()=>$P0;return$P0+1;}",
        summary: undefined,
      },
      { name: "inner", line: 8, exported: false, body: "other", summary: undefined },
      { name: "nameOf", line: 12, exported: false, body: "$P0.name", summary: undefined },
      {
        name: "load",
        line: 13,
        exported: false,
        body: "{returnyield*read($P0);}",
        summary: undefined,
      },
    ]);
  });
});

describe("duplicate functions", () => {
  const functions = productionModules().flatMap(functionsOf);
  const shared = sharedHelperModules()
    .flatMap(functionsOf)
    .filter((fn) => fn.exported === true);
  const groups = identicalGroups(functions);
  const copies = sharedNameCopies(functions, shared);
  const known = new Set(baseline.identical.map((group) => group.join(" ")));
  const groupKey = (group: ReadonlyArray<ScannedFunction>) => unique(group.map(site)).join(" ");

  it("reads the production modules and the shared helpers", () => {
    expect(functions.length).toBeGreaterThan(1000);
    expect(shared.map((fn) => fn.name)).toEqual(
      expect.arrayContaining(["compareCodeUnits", "plural", "sanitize"]),
    );
  });

  it("adds no function whose body another file already has", () => {
    expect(
      groups
        .filter((group) => known.has(groupKey(group)) === false)
        .map(
          (group) =>
            `${group.map(at).join(", ")} have one body. Keep one, export it from the lowest module ` +
            "every caller may import, and import it everywhere else.",
        ),
    ).toEqual([]);
  });

  it("adds no module-local function named like a shared helper", () => {
    const listed = new Set(baseline.sharedNames);
    expect(
      copies
        .filter(({ fn }) => listed.has(site(fn)) === false)
        .map(
          ({ fn, helper }) =>
            `${at(fn)} is module-local, and ${at(helper)} is a shared helper with that name. ` +
            "Import the shared helper or extend it, moving it down to a module both may import when this one " +
            "cannot import it. When the two differ on purpose, rename the local one.",
        ),
    ).toEqual([]);
  });

  it("keeps the baseline to duplicates that still exist", () => {
    const current = new Set(groups.map(groupKey));
    const currentCopies = new Set(copies.map(({ fn }) => site(fn)));
    expect({
      identical: baseline.identical
        .map((group) => group.join(" "))
        .filter((key) => current.has(key) === false),
      sharedNames: baseline.sharedNames.filter((entry) => currentCopies.has(entry) === false),
    }).toEqual({ identical: [], sharedNames: [] });
  });

  it("keeps the baseline sorted, so a diff shows what changed", () => {
    expect(baseline.identical.map((group) => [...group])).toEqual(
      baseline.identical
        .map((group) => unique(group))
        .toSorted((left, right) => compareCodeUnits(left.join(" "), right.join(" "))),
    );
    expect(baseline.sharedNames).toEqual(unique(baseline.sharedNames));
  });
});
