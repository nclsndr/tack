import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compareCodeUnits } from "@tackup/definitions";
import { describe, expect, it } from "vitest";
import { isProductionModule, isTestCode } from "../support/imports.ts";
import { repositoryRoot } from "../support/paths.ts";

/**
 * A way of writing a rule by hand that a helper owns, or should. A production file under `files`, or
 * a file of test code for a row that sets `tests`, that writes `pattern` fails with `useInstead`,
 * unless it is the helper's `home` or `allowed` lets it.
 *
 * `allowed` counts the sites each file had when the row was added. It may only shrink: the test
 * fails when a file writes the pattern more often than its count, and when it writes it less often,
 * until the count is lowered, so a fixed site cannot come back. Never raise a count or add a file;
 * when a fix removes a pattern for good, add a row.
 */
type BannedPattern = {
  /** What the pattern writes by hand, as the failure names it. */
  readonly writes: string;
  /** A global pattern; it may span lines, as the formatter wraps long calls. */
  readonly pattern: RegExp;
  /** Repository-relative globs of the files the row covers; test code is left out unless `tests` is set. */
  readonly files: ReadonlyArray<string>;
  /** Repository-relative globs of files under `files` that the row leaves out: the word is theirs. */
  readonly except?: ReadonlyArray<string>;
  /** The row covers test code (`isTestCode`) instead of production code. */
  readonly tests?: true;
  /** The helper's own module, which may write the pattern. */
  readonly home?: string;
  readonly allowed: Readonly<Record<string, number>>;
  readonly useInstead: string;
};

const production = ["apps/cli/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"];

/** The docs code that checks a document's text without the reader, as `tack source check` does. */
const documentChecks = [
  "packages/docs/src/authoring/{check,frontmatter}.ts",
  "packages/docs/src/figures/{check,static-props}.ts",
  "packages/docs/src/icons/usage.ts",
  "packages/extension-docs/src/reader/{document-rules,figure-check}.ts",
];

const bannedPatterns: ReadonlyArray<BannedPattern> = [
  {
    writes: "an error's text by hand (`error instanceof Error ? error.message : String(error)`)",
    pattern: /instanceof Error\s*\?\s*(\w+)\.message\s*:\s*String\(\1\)/g,
    files: production,
    home: "packages/docs/src/error-text.ts",
    allowed: {
      "packages/docs/src/app/shell.tsx": 2,
      "packages/docs/src/engine-process.ts": 1,
      "packages/docs/src/engine.ts": 1,
      "packages/docs/src/figures/engine-layout.ts": 1,
      "packages/docs/src/figures/static-props.ts": 1,
      "packages/docs/src/routes.ts": 1,
      "packages/docs/src/runtime.tsx": 2,
      "packages/docs/src/source.ts": 1,
      "packages/docs/src/watcher.ts": 1,
    },
    useInstead:
      "Keep the failure typed and let the view word it. For text from an unknown thrown value, " +
      "use `errorText` of `packages/docs/src/error-text.ts`.",
  },
  {
    writes: "a second reading of a document's frontmatter (`parseYamlNodes(`)",
    pattern: /\bparseYamlNodes\(/g,
    files: ["packages/docs/src/**/*.{ts,tsx}", "packages/extension-docs/src/**/*.ts"],
    home: "packages/docs/src/authoring/frontmatter.ts",
    allowed: {
      // Its definition builds the value `parseYaml` returns.
      "packages/docs/src/yaml.ts": 1,
    },
    useInstead:
      "Use `readFrontmatter` of `packages/docs/src/authoring/frontmatter.ts`, which the reader, " +
      "search and `tack source check` share, so they read its metadata the same way.",
  },
  {
    writes: "a second set of rules for the reader settings (`resolveReaderSettings(`)",
    pattern: /(?<!function )\bresolveReaderSettings\(/g,
    files: ["packages/docs/src/**/*.{ts,tsx}", "packages/extension-docs/src/**/*.ts"],
    home: "packages/docs/src/resource-config.ts",
    allowed: {},
    useInstead:
      "Use `resolveReaderResource` of `packages/docs/src/resource-config.ts` to load a resource, " +
      "or `checkReaderResource` to only check one: they refuse the same settings for the same reason.",
  },
  {
    writes: "a failure flattened to its message (`mapError((cause) => … cause.message …)`)",
    pattern:
      /\bmapError\(\s*(?:[^()]*?,\s*)?\(?(\w+)\)?(?:\s*:\s*[\w.<>]+)?\s*=>[^;]{0,160}?\b\1\.message\b/g,
    files: production,
    allowed: {
      "apps/cli/src/cli/commands/command-builder.ts": 1,
      "apps/cli/src/cli/host/docs-host.ts": 1,
      "apps/cli/src/features/guides/guides.ts": 1,
      "apps/cli/src/features/profiles/bundle-export.ts": 1,
      "apps/cli/src/features/projects/project.ts": 1,
      "apps/cli/src/features/removal/adapter-disablement.ts": 1,
      "apps/cli/src/features/sources/profile-files.ts": 1,
      "apps/cli/src/features/sources/resource-frontmatter.ts": 3,
      "apps/cli/src/features/sources/source-scaffold.ts": 3,
      "apps/cli/src/platform/state/state.ts": 4,
      "packages/extension-docs/src/docs-selection.ts": 2,
      "packages/extension-docs/src/docs.ts": 4,
    },
    useInstead:
      "Keep what the failure knows. A schema failure keeps its issues and their paths " +
      "(`SchemaIssue`), as `apps/cli/src/domain/sources/source-schema.ts` formats them; a " +
      "filesystem failure in `features` goes through `fileAccessFailure` of " +
      "`apps/cli/src/features/file-access.ts`.",
  },
  {
    writes: 'a plural by hand (`count === 1 ? "" : "s"`, `count === 1 ? "doc" : "docs"`)',
    pattern: /=== 1\s*\?\s*"(\w*)"\s*:\s*"\1e?s"/g,
    files: production,
    home: "packages/definitions/src/extension/doctor-checks.ts",
    allowed: {
      "apps/cli/src/cli/envelope/outcomes.ts": 1,
      "apps/cli/src/cli/explorer/folder.ts": 2,
      "apps/cli/src/cli/human/extension-views.ts": 1,
      "apps/cli/src/domain/extensions/extension-need.ts": 1,
      "packages/docs/src/figures/authored-model.ts": 1,
      "packages/docs/src/figures/check.ts": 1,
      "packages/docs/src/figures/frame.tsx": 1,
      "packages/docs/src/figures/schema-model.ts": 2,
      "packages/docs/src/project-header.tsx": 1,
      "packages/docs/src/review.tsx": 1,
      "packages/docs/src/runtime.tsx": 1,
    },
    useInstead:
      "Use `plural` of `apps/cli/src/cli/human/view.ts` in the CLI's views, which also takes an " +
      "irregular plural, or `plural` of `@tackup/definitions` in a workspace that depends on it.",
  },
  {
    writes: "a figure's frame, panel and view state by hand (`useFigureView(`)",
    pattern: /(?<!function )\buseFigureView\(/g,
    files: ["packages/docs/src/**/*.{ts,tsx}"],
    home: "packages/docs/src/figures/cased-figure.tsx",
    allowed: {},
    useInstead:
      "Use `CasedFigure` of `packages/docs/src/figures/cased-figure.tsx`, which every drawn " +
      "figure shares, and give it the model, the words and the drawing.",
  },
  {
    writes: 'a legend square by hand (`className="tack-legend-swatch"`)',
    pattern: /className="tack-legend-swatch"/g,
    files: ["packages/docs/src/**/*.{ts,tsx}"],
    home: "packages/docs/src/figures/frame.tsx",
    allowed: {},
    useInstead:
      "Use `swatch` of `packages/docs/src/figures/frame.tsx`, and `lineMark` beside it for a link.",
  },
  {
    writes: "a word capitalised by hand (`.charAt(0).toUpperCase()`) in the CLI",
    pattern: /\.charAt\(0\)\.toUpperCase\(\)/g,
    files: ["apps/cli/src/**/*.ts"],
    home: "apps/cli/src/cli/human/view.ts",
    allowed: {},
    useInstead:
      "Use `kindHeading` of `apps/cli/src/cli/human/view.ts` for a kind at the start of a " +
      "sentence or heading, and `kindPlurals` for its plural: a kind's nouns live there once.",
  },
  {
    writes: "a locale-dependent comparison (`.localeCompare(`)",
    pattern: /\.localeCompare\(/g,
    files: production,
    home: "packages/docs/src/navigation.ts",
    allowed: {
      "packages/docs/src/icons/catalog-builder.ts": 1,
      "packages/docs/src/search.ts": 1,
      "packages/docs/src/source.ts": 1,
    },
    useInstead:
      "Use `compareCodeUnits` of `@tackup/definitions`, which orders the same way on every " +
      "machine. Only the reader's navigation sorts titles for people, by locale.",
  },
  {
    writes: "padding by code units (`.padEnd(`) in terminal output",
    pattern: /\.padEnd\(/g,
    // The CLI folders that may import `human`; `commands` and `envelope` sit below it.
    files: ["apps/cli/src/cli/{human,explorer,routes,host}/**/*.ts"],
    allowed: {
      "apps/cli/src/cli/explorer/destination.ts": 1,
      "apps/cli/src/cli/explorer/editor.ts": 2,
      "apps/cli/src/cli/explorer/entries.ts": 2,
      "apps/cli/src/cli/explorer/profile-menu.ts": 1,
    },
    useInstead:
      "Use `padEnd` of `apps/cli/src/cli/human/text.ts`, which counts terminal columns, so wide " +
      "characters and color escapes keep a column straight.",
  },
  {
    writes: "the reader's error for a path outside its source by hand (`resolves outside the`)",
    pattern: /resolves outside the\b|inside the registered source\b/g,
    files: ["packages/docs/src/**/*.{ts,tsx}"],
    home: "packages/docs/src/config.ts",
    allowed: {},
    useInstead:
      "Word it with `outsideSource` of `packages/docs/src/config.ts`, so every path that leaves " +
      "its source says the same thing: it resolves outside the registered source.",
  },
  {
    writes: "a name of the reader that `CONTEXT.md` retired (`worktree`, `customization`, …)",
    pattern:
      /\b(?:worktrees?|customizations?|ReaderCustomization|ReaderConfig|sourceVersion|pageVersion|pageRevision|readerRevision|settingsGeneration)\b|\b[Rr]eader config(?:uration)?\b/g,
    files: ["packages/docs/src/**/*.{ts,tsx}", "packages/definitions/src/docs/**/*.ts"],
    allowed: {
      // A Git worktree in Git's own sense, which the glossary keeps.
      "packages/docs/src/checkout.ts": 1,
    },
    useInstead:
      "Use the glossary's words: `projectRoot` or `sourceRoot` for a root, `ReaderSettings`, " +
      "source modules, and the three version names `contentVersion`, `corpusRevision` and " +
      "`sessionGeneration`.",
  },
  {
    writes: "`document` in a name of the reader's page code (`ReaderDocument`, `documentRoute`, …)",
    // A page is what the reader renders: its record, route, navigation, protocol and views say
    // page. The document checks of `except` read a document's text without the reader, so the word
    // is theirs. The DOM's own names keep it everywhere. A bare `document` counts only where it
    // cannot be the DOM's: a binding, a parameter or a type.
    pattern:
      /\b(?!ownerDocument\b|compareDocumentPosition\b|documentElement\b|parseDocument\b)(?:\w+Documents?\b|\w+Document\w+|Document(?!s?\b)\w+|documents?[A-Z]\w*)|\bdocuments\s*[:=]|\.documents\b|\bdocuments\.\w|\(documents?\)\s*=>|\(documents?\s*,|\{\s*documents?\s*\}|\b(?:const|let) documents?\b|\bdocuments?\??: (?:readonly )?(?:Pick<)?Reader|<Document\b/g,
    files: ["packages/docs/src/**/*.{ts,tsx}", "packages/extension-docs/src/**/*.ts"],
    except: documentChecks,
    allowed: {
      // The document a page is built from: its questions and checks, and its load failure.
      "packages/docs/src/authoring/questions.ts": 1,
      "packages/docs/src/project-corpus.ts": 4,
      "packages/docs/src/source.ts": 10,
      "packages/extension-docs/src/docs-availability.ts": 6,
      "packages/extension-docs/src/views/inspection-views.ts": 5,
      // The `document` a search hit cites, and the `documents` count of the `tack docs` payload.
      "packages/docs/src/search.ts": 1,
      "packages/extension-docs/src/views/reader-views.ts": 1,
      "packages/extension-docs/src/docs.ts": 1,
      // A YAML document, in the `yaml` package's sense.
      "packages/docs/src/yaml.ts": 2,
    },
    useInstead:
      "Say page, as `CONTEXT.md`'s Page does: `ReaderPage`, `pageRoute`, `pages`. Code that " +
      "checks a document's text without the reader says document and belongs with the checks of " +
      "`except`.",
  },
  {
    writes: "`page` in a name of the code that checks documents (`checkPage`, `pagesUnder`, …)",
    // `tack source check` reads each Markdown or MDX file without the reader: it checks documents.
    // The reader's own record, `ReaderPage`, keeps its word.
    pattern:
      /\b(?!ReaderPage)(?:\w+Pages?\w*|Pages?\w*|pages?[A-Z]\w*)\b|\b(?:const|let)\s+pages?\b|\(pages?\)\s*=>|\(pages?\s*,|\{\s*pages?\s*\}|\bpages?\??:\s|\.pages?\b/g,
    files: [
      ...documentChecks,
      "apps/cli/src/features/check/**/*.ts",
      "apps/cli/src/cli/routes/check.ts",
    ],
    allowed: {},
    useInstead:
      "Say document, as `CONTEXT.md`'s Document does: `checkDocument`, `documentIconUses`, " +
      "`DocumentRule`.",
  },
  {
    writes: '"document" in the reader\'s own text (`"Search documents"`, `No documents match.`)',
    // The reader shows pages. Comments may name the document a page is built from. The DOM's
    // `document` is followed by a property, a call or an operator.
    pattern:
      /(?<!\/\/.*|^\s*\*.*|\/\*.*|typeof )\b[Dd]ocuments?(?=[ "'`<,:)!?]|\.[\s"'`<]|'s\b|$)(?! (?:===|!==|&&|\|\||\?\?|as |instanceof |in ))/gm,
    files: ["packages/docs/src/**/*.tsx", "packages/docs/src/routes.ts"],
    allowed: {},
    useInstead:
      "Say page, as `CONTEXT.md`'s Page does: `Search pages`, `No pages match.`, `Choose a page`.",
  },
  {
    writes: "`theme` for the folder a reader session generates",
    // Rspress's `@rspress/core/theme` and the reader's `app/theme.ts` keep the word: it is theirs.
    pattern:
      /\b(?:the|its|a|private|temporary|reader|generated|stale) theme\b|\btheme\b\s*[:,}=)]|[.{]\s*theme\b|tack-reader-theme/g,
    files: ["packages/docs/src/**/*.{ts,tsx}", "packages/definitions/src/docs/**/*.ts"],
    allowed: {},
    useInstead:
      "Call it the session's generated folder, `generated`, as `CONTEXT.md`'s Reader cache does.",
  },
  {
    writes: "an English word list by hand (`new Intl.ListFormat(`)",
    pattern: /new Intl\.ListFormat\(/g,
    // The CLI's helper; a package that first needs one moves it to `@tackup/definitions`.
    files: ["apps/cli/src/**/*.{ts,tsx}"],
    home: "apps/cli/src/domain/word-lists.ts",
    allowed: {},
    useInstead:
      "Use `andList` or `orList` of `apps/cli/src/domain/word-lists.ts`, which every layer of " +
      "the CLI may import.",
  },
  {
    writes: "a glob compiled with other options than `globOptions` (`picomatch(pattern)`)",
    pattern: /\bpicomatch(?:\.\w+)?\((?!(?:[^()]|\([^()]*\))*,\s*globOptions\b)/g,
    files: production,
    // It reads the `include` of a `tsconfig.json`, whose dialect is TypeScript's.
    except: ["packages/extension-scripts/src/script-types.ts"],
    allowed: {},
    useInstead:
      "Pass `globOptions` of `@tackup/definitions`, so a bracket and a dot name mean the same in " +
      "every glob, and read an `include` or `exclude` pattern through `patternGlob`.",
  },
  {
    writes: "a dependency edge as its kind and name (`${dependency.kind} ${dependency.name}`)",
    pattern: /dependency\.kind\}\s*\$\{(?:\w+\.)?dependency\.name\}/g,
    files: production,
    home: "apps/cli/src/domain/references/resource-reference.ts",
    allowed: {},
    useInstead:
      "Print the edge as its metadata writes it, `source:kind:name`, with `referenceOfParts` of " +
      "`apps/cli/src/domain/references/resource-reference.ts`.",
  },
  {
    writes: "a temporary folder made by hand in a test (`mkdtemp`, `mkdtempSync`)",
    pattern: /\bmkdtemp\w*\(/g,
    files: [
      "apps/*/{src,test}/**/*.{ts,tsx}",
      "packages/*/{src,test}/**/*.{ts,tsx}",
      "test/{repo,setup,support}/**/*.ts",
    ],
    tests: true,
    home: "packages/test-kit/src/folders.ts",
    allowed: {
      "apps/cli/src/features/imports/local-change.test.ts": 1,
      "apps/cli/test/cli/discovery.system.test.ts": 1,
      "apps/cli/test/cli/payload-schemas.host.test.ts": 1,
      "apps/cli/test/docs/docs-review-wait.host.test.ts": 1,
      "apps/cli/test/docs/reader-shutdown.system.test.ts": 1,
      "apps/cli/test/explore/cli-explorer-pty.system.test.ts": 1,
      "apps/cli/test/explore/cli-explorer.system.test.ts": 1,
      "apps/cli/test/init/builtins-dir.system.test.ts": 1,
      "apps/cli/test/pick/source-qualified-picks.host.test.ts": 1,
      "apps/cli/test/script/script-api.system.test.ts": 1,
      "apps/cli/test/source/yaml-parsers-agree.unit.test.ts": 1,
      "apps/cli/test/support/builtin-world.ts": 1,
      "apps/cli/test/support/git-shim.ts": 1,
      "apps/cli/test/version/version.host.test.ts": 1,
      "apps/cli/test/version/version.system.test.ts": 2,
      "test/repo/duplicate-functions.repo.test.ts": 1,
    },
    useInstead:
      "Take the folder from `@tackup/test-kit/folders`: `testFolder`, removed when its test " +
      "finishes; `scratchFolder`, whose `remove` goes to `beforeAll` or `afterAll`; or " +
      "`withScratchFolder`. An Effect test takes `fs.makeTempDirectoryScoped`, which its scope removes.",
  },
  {
    writes: "a script's text by hand in a test (`export default defineScript`)",
    pattern: /export default defineScript\(/g,
    files: ["apps/*/{src,test}/**/*.{ts,tsx}", "packages/*/{src,test}/**/*.{ts,tsx}"],
    tests: true,
    home: "packages/test-kit/src/texts.ts",
    allowed: {
      "apps/cli/test/script/script-api.system.test.ts": 6,
      "packages/extension-scripts/src/platform/execution-platform.test.ts": 1,
    },
    useInstead: "Build it with `scriptText` of `@tackup/test-kit/texts`.",
  },
  {
    writes: "a step of `onTackWorld` that never runs (`must(…)` with no `yield*`)",
    pattern: /^\s*(?:must|writeSource)\(/gm,
    files: ["apps/cli/{src,test}/**/*.ts"],
    tests: true,
    allowed: {},
    useInstead:
      "Write `yield* must(…)` or `yield* writeSource(…)`: alone, the call only builds it.",
  },
  {
    writes:
      'a plain-object test by hand (`typeof value === "object" && value !== null && Array.isArray(value) === false`)',
    pattern:
      /typeof (\w+) === "object" &&\s*\1 !== null &&\s*(?:!Array\.isArray\(\1\)|Array\.isArray\(\1\) === false)/g,
    // The CLI's helper; the packages cannot import it.
    files: ["apps/cli/src/**/*.{ts,tsx}"],
    home: "apps/cli/src/domain/identity/portable.ts",
    allowed: {},
    useInstead: "Use `isPlainObject` of `apps/cli/src/domain/identity/portable.ts`.",
  },
  {
    writes: "a settings file read with numbers JavaScript rounds (`JSON.parse`, `fromJsonString`)",
    pattern: /\b(?:JSON\.parse|fromJsonString|UnknownFromJsonString|parseJson)\b/g,
    files: ["apps/cli/src/{domain,features}/settings-entries/**/*.ts"],
    allowed: {},
    useInstead:
      "Use `parseExactJson` of `apps/cli/src/domain/identity/exact-json.ts`: Tack writes the file " +
      "back, and a rounded number changes the operator's value.",
  },
  {
    writes: "a scoped temporary folder in the bundle code (`makeTempDirectoryScoped(`)",
    pattern: /\bmakeTempDirectoryScoped\(/g,
    files: ["apps/cli/src/features/profiles/**/*.ts"],
    allowed: {},
    useInstead:
      "Release the folder with `removePayloadFolder` of " +
      "`apps/cli/src/features/removal/bundle-revisions.ts`: a bundle can hold a read-only folder, " +
      "whose removal the scoped one fails after the command did its work.",
  },
  {
    writes: "a decode that throws in a use case (`Schema.decodeUnknownSync(`)",
    pattern: /\bdecodeUnknownSync\(/g,
    files: ["apps/cli/src/features/**/*.ts"],
    allowed: {
      // Each runs inside a `try` that turns the throw into a finding or a typed error.
      "apps/cli/src/features/profiles/bundle-support.ts": 1,
      "apps/cli/src/features/sources/bundle-integrity.ts": 1,
    },
    useInstead:
      "Use `Schema.decodeUnknownEffect` or `Schema.decodeUnknownResult` and report the failure: " +
      "what an operator wrote can be invalid, and a throw ends the command in `internal-error`.",
  },
  {
    writes: "the operator's home read from the environment by hand (`environment.HOME`)",
    pattern: /"HOME"|\.HOME\b/g,
    files: ["apps/cli/src/**/*.{ts,tsx}"],
    home: "apps/cli/src/domain/setup/operator-home.ts",
    allowed: {},
    useInstead:
      "Use `operatorHome` of `apps/cli/src/domain/setup/operator-home.ts`: a `HOME` that is " +
      "not an absolute path names no folder, and a path joined to it falls in the current folder.",
  },
];

/** The line of each site where a row's pattern appears, by repository-relative file. */
const sitesOf = (row: BannedPattern): ReadonlyMap<string, ReadonlyArray<number>> => {
  const matching = (globs: ReadonlyArray<string>) =>
    globSync([...globs], { cwd: repositoryRoot }).map((path) => path.replaceAll("\\", "/"));
  const excepted = new Set(matching(row.except ?? []));
  return new Map(
    matching(row.files)
      .filter((path) => excepted.has(path) === false)
      .filter((path) => (row.tests === true ? isTestCode(path) : isProductionModule(path)))
      .toSorted(compareCodeUnits)
      .flatMap((path) => {
        const text = readFileSync(join(repositoryRoot, path), "utf8");
        const lines = [...text.matchAll(row.pattern)].map(
          (match) => text.slice(0, match.index).split("\n").length,
        );
        return lines.length === 0 ? [] : [[path, lines] as const];
      }),
  );
};

describe.each(bannedPatterns)("a rule a helper owns: $writes", (row) => {
  const sites = sitesOf(row);
  const countOf = (path: string) => sites.get(path)?.length ?? 0;

  it("is written by hand at no new site", () => {
    expect(
      [...sites]
        .filter(([path, lines]) => path !== row.home && lines.length > (row.allowed[path] ?? 0))
        .map(
          ([path, lines]) =>
            `${path}:${lines.join(",")} writes ${row.writes}: ${lines.length} sites, ` +
            `${row.allowed[path] ?? 0} allowed. ${row.useInstead}`,
        ),
    ).toEqual([]);
  });

  it("allows no more sites than remain, so the counts shrink", () => {
    expect(
      Object.entries(row.allowed)
        .filter(([path, count]) => countOf(path) < count)
        .map(([path, count]) => `${path}: lower its count from ${count} to ${countOf(path)}`),
    ).toEqual([]);
  });
});
