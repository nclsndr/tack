import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compareCodeUnits } from "@tackup/definitions";
import { describe, expect, it } from "vitest";
import { repositoryRoot } from "#test/support/paths.ts";

/**
 * A way of writing a rule that a helper already owns. A production file under `files` that writes
 * `pattern` fails, with `useInstead`, unless it is the helper's `home` or is listed in `allowed`.
 *
 * `allowed` holds the files that wrote the pattern when the row was added. It may only shrink: the
 * test fails on a listed file that no longer writes it, so a fixed file cannot fall back. Never add
 * a file to it; when a fix removes a pattern for good, add a row.
 */
type BannedPattern = {
  /** What the pattern writes by hand, as the failure names it. */
  readonly writes: string;
  readonly pattern: RegExp;
  /** Repository-relative globs of the files the row covers; tests and test support are left out. */
  readonly files: ReadonlyArray<string>;
  /** The helper's own module, which may write the pattern. */
  readonly home?: string;
  readonly allowed: ReadonlyArray<string>;
  readonly useInstead: string;
};

const production = ["apps/cli/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"];

const bannedPatterns: ReadonlyArray<BannedPattern> = [
  {
    writes: "an error's text by hand (`error instanceof Error ? error.message : String(error)`)",
    pattern: /instanceof Error \? (\w+)\.message : String\(\1\)/,
    files: production,
    home: "packages/docs/src/server.ts",
    allowed: [
      "packages/docs/src/app/shell.tsx",
      "packages/docs/src/engine-process.ts",
      "packages/docs/src/engine.ts",
      "packages/docs/src/figures/engine-layout.ts",
      "packages/docs/src/figures/static-props.ts",
      "packages/docs/src/project-corpus.ts",
      "packages/docs/src/review-draft-sync.ts",
      "packages/docs/src/routes.ts",
      "packages/docs/src/runtime.tsx",
      "packages/docs/src/source.ts",
      "packages/docs/src/watcher.ts",
    ],
    useInstead:
      "Keep the failure typed and let the view word it. For text from an unknown thrown value, " +
      "use `messageOf` of `packages/docs/src/server.ts`: export it, or move it down to a module " +
      "both files may import.",
  },
  {
    writes: "a failure flattened to its message (`mapError((cause) => … cause.message …)`)",
    pattern: /\bmapError\([^\n]*?\(?(\w+)\)?\s*=>[^\n]*?\b\1\.message\b/,
    files: production,
    allowed: [
      "apps/cli/src/cli/host/docs-host.ts",
      "apps/cli/src/domain/imports/import-record.ts",
      "apps/cli/src/features/removal/adapter-disablement.ts",
      "apps/cli/src/features/sources/profile-files.ts",
      "apps/cli/src/features/sources/resource-frontmatter.ts",
      "apps/cli/src/platform/state/state.ts",
    ],
    useInstead:
      "Keep what the failure knows. A filesystem failure goes through `fileAccessFailure` of " +
      "`apps/cli/src/features/file-access.ts`; a schema failure keeps its issues (`SchemaIssue`) " +
      "with their paths, as `apps/cli/src/domain/sources/source-schema.ts` does.",
  },
  {
    writes: 'a plural by hand (`count === 1 ? "" : "s"`)',
    pattern: /=== 1 \? "" : "s"/,
    files: production,
    home: "packages/definitions/src/extension/doctor-checks.ts",
    allowed: ["apps/cli/src/cli/envelope/outcomes.ts", "packages/docs/src/review.tsx"],
    useInstead:
      "Use `plural` of `apps/cli/src/cli/human/view.ts` in the CLI's views, which also takes an " +
      "irregular plural, or `plural` of `@tackup/definitions` elsewhere.",
  },
  {
    writes: "a locale-dependent comparison (`.localeCompare(`)",
    pattern: /\.localeCompare\(/,
    files: production,
    home: "packages/docs/src/navigation.ts",
    allowed: [
      "packages/docs/src/icons/catalog-builder.ts",
      "packages/docs/src/search.ts",
      "packages/docs/src/source.ts",
    ],
    useInstead:
      "Use `compareCodeUnits` of `@tackup/definitions`, which orders the same way on every machine. " +
      "Only the reader's navigation sorts titles for people, by locale.",
  },
  {
    writes: "padding by code units (`.padEnd(`) in terminal output",
    pattern: /\.padEnd\(/,
    files: ["apps/cli/src/cli/**/*.ts"],
    allowed: [
      "apps/cli/src/cli/explorer/destination.ts",
      "apps/cli/src/cli/explorer/editor.ts",
      "apps/cli/src/cli/explorer/entries.ts",
      "apps/cli/src/cli/explorer/profile-menu.ts",
    ],
    useInstead:
      "Use `padEnd` of `apps/cli/src/cli/human/text.ts`, which counts terminal columns, so wide " +
      "characters and color escapes keep a column straight.",
  },
];

const isProduction = (path: string) => /\.(?:test|test-support|d)\.tsx?$/.test(path) === false;

/** The lines that write a row's pattern, by repository-relative file. */
const sitesOf = (row: BannedPattern): ReadonlyMap<string, ReadonlyArray<number>> =>
  new Map(
    globSync([...row.files], { cwd: repositoryRoot })
      .map((path) => path.replaceAll("\\", "/"))
      .filter(isProduction)
      .toSorted(compareCodeUnits)
      .flatMap((path) => {
        const lines = readFileSync(join(repositoryRoot, path), "utf8")
          .split("\n")
          .flatMap((line, index) => (row.pattern.test(line) === true ? [index + 1] : []));
        return lines.length === 0 ? [] : [[path, lines] as const];
      }),
  );

describe.each(bannedPatterns)("a rule a helper owns: $writes", (row) => {
  const sites = sitesOf(row);

  it("is written by hand in no new file", () => {
    const allowed = new Set([...row.allowed, ...(row.home === undefined ? [] : [row.home])]);
    expect(
      [...sites]
        .filter(([path]) => allowed.has(path) === false)
        .map(
          ([path, lines]) => `${path}:${lines.join(",")} writes ${row.writes}. ${row.useInstead}`,
        ),
    ).toEqual([]);
  });

  it("lists only files that still write it, so the list shrinks", () => {
    expect(row.allowed.filter((path) => sites.has(path) === false)).toEqual([]);
  });
});
