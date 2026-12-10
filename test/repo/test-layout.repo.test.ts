import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { importsOf, sourceFilesUnder } from "../support/imports.ts";
import { repositoryRoot } from "../support/paths.ts";

/**
 * The folders of `apps/cli/test`: one per top-level command of `tack --help` that has tests, named
 * after its first word (a command group such as `source`, or a command such as `sync`), `version`
 * for the `--version` flag, and `cli`, `human` and `repo` for what no single command owns. A test
 * goes to the folder of the command whose behaviour it asserts.
 */
const cliTestFolders = {
  adapter: "`adapter enable` and `disable`, and how each adapter links",
  bundle: "`bundle export`, `apply`, `check` and `inspect`",
  catalog: "the catalog report and its text",
  cli: "rules every command shares: parsing, help, the envelope, payloads, dispatch, completion",
  docs: "`docs` commands and the reader that `docs serve` runs",
  doctor: "`doctor`",
  explore: "the explorer that `explore` opens",
  extension: "`extension enable` and `disable`, and what an extension needs",
  guide: "`guide`",
  human: "the shared text views and the view rules across commands",
  import: "`import`, and the remote fixture it reads",
  init: "`init`, and the built-in skills and built-in copy it sets up",
  pick: "`pick include` and `exclude`, and resource references",
  profile: "profile commands, `profile check` included",
  project: "`project` commands, nested roots and setup hints",
  repo: "repository checks that need the CLI's code; the others are in the root `test/repo`",
  script: "`script` commands and the script API",
  source: "`source` commands, `source check` and the parsing of tack.yaml",
  state: "`state` commands and the state document",
  status: "`status`, and the setup warnings it reports",
  sync: "`sync`, and the batches a kill interrupts",
  version: "`--version`",
} as const;

/**
 * What the root `test/` folder holds: the repository checks, their kit and the shared setup, with
 * the manifest of the workspace `@tackup/test` and the packages it installs.
 */
const rootTestEntries = [
  "node_modules",
  "package.json",
  "repo",
  "setup",
  "support",
  "tsconfig.json",
];

/**
 * What a `.unit` test may not reach, directly or through the test support it imports: a CLI process,
 * the live test layer or a temporary machine. A test that needs one is a `.host` test.
 */
const beyondUnit = {
  /** The CLI kit modules that run the CLI or another process, or build the live layer or a machine. */
  kit: [
    "live-test-layer.ts",
    "tack-process.ts",
    "host-runner.ts",
    "process.ts",
    "tack-world.ts",
    "state-fixture.ts",
    "docs-world.ts",
    "import-world.ts",
    "builtin-world.ts",
    "profile-fixture.ts",
  ],
  /** The CLI's live layers, which the kit's runners and the live test layer assemble. */
  source: ["apps/cli/src/bootstrap/", "apps/cli/src/platform/"],
  packages: ["node:child_process", "child_process"],
  /** Bun's process calls, which need no import. */
  calls: /\bBun\.(?:spawn|spawnSync|\$)/,
};

const cliPackage = join(repositoryRoot, "apps/cli");
const cliTestRoot = join(cliPackage, "test");
const cliKit = join(cliTestRoot, "support");
const rootTestRoot = join(repositoryRoot, "test");

/** The CLI package's `exports`, which name two kit modules too, such as `./test/tack-process`. */
const cliExports = Schema.decodeUnknownSync(
  Schema.Struct({ exports: Schema.Record(Schema.String, Schema.String) }),
)(JSON.parse(readFileSync(join(cliPackage, "package.json"), "utf8"))).exports;

/** Every test file under a folder, as a path from it with forward slashes. */
const testsUnder = (folder: string) =>
  sourceFilesUnder(folder)
    .map((path) => relative(folder, path).replaceAll("\\", "/"))
    .filter((path) => /\.test\.tsx?$/.test(path) === true);

const cliTests = testsUnder(cliTestRoot);
const rootTests = testsUnder(rootTestRoot);

/** The level a test file's suffix names, or `undefined` without one. */
const levelOf = (path: string) => /\.(unit|host|system|repo)\.test\.ts$/.exec(path)?.[1];

/**
 * Where one import of a CLI test file leads: an absolute path for the `#test/*` alias, a relative
 * import or a `@tackup/cli` export, with `.ts` added when the import leaves it out; the specifier
 * itself for any other package.
 */
const resolveImport = (from: string, specifier: string) => {
  const exported =
    specifier.startsWith("@tackup/cli/") === true
      ? cliExports[`./${specifier.slice("@tackup/cli/".length)}`]
      : undefined;
  const target =
    specifier.startsWith("#test/") === true
      ? join(cliTestRoot, specifier.slice("#test/".length))
      : specifier.startsWith(".") === true
        ? resolve(dirname(from), specifier)
        : exported === undefined
          ? undefined
          : join(cliPackage, exported);
  if (target === undefined) return specifier;
  return existsSync(target) === false && existsSync(`${target}.ts`) === true
    ? `${target}.ts`
    : target;
};

/** Every import of one file, resolved. */
const resolvedImportsOf = (path: string) =>
  importsOf(path).map((specifier) => resolveImport(path, specifier));

/** Whether an import leads to test code a test reaches through: a module of `apps/cli/test`, or a `.test-support.ts`. */
const isTestCode = (target: string) =>
  (target.startsWith(`${cliTestRoot}${sep}`) === true ||
    target.endsWith(".test-support.ts") === true) &&
  /\.tsx?$/.test(target) === true &&
  existsSync(target) === true;

/** These files and the test code they reach through their imports, at any depth. */
const testCodeFrom = (
  files: ReadonlyArray<string>,
  seen: ReadonlySet<string> = new Set(),
): ReadonlySet<string> => {
  const fresh = [...new Set(files)].filter((file) => seen.has(file) === false);
  return fresh.length === 0
    ? seen
    : testCodeFrom(
        fresh.flatMap(resolvedImportsOf).filter(isTestCode),
        new Set([...seen, ...fresh]),
      );
};

/** Whether a resolved import is one a `.unit` test may not reach. */
const isBeyondUnit = (target: string) =>
  beyondUnit.kit.some((module) => target === join(cliKit, module)) ||
  beyondUnit.source.some((folder) => target.startsWith(join(repositoryRoot, folder)) === true) ||
  beyondUnit.packages.includes(target);

/** A resolved import as a report names it: from the repository root, or the package itself. */
const shown = (target: string) =>
  isAbsolute(target) === true ? relative(repositoryRoot, target).replaceAll(sep, "/") : target;

describe("the test layout", () => {
  it("keeps every CLI test in the folder of its command", () => {
    expect(
      cliTests.filter((path) => {
        const [folder = "", file, ...deeper] = path.split("/");
        return (
          file === undefined || deeper.length > 0 || Object.hasOwn(cliTestFolders, folder) === false
        );
      }),
    ).toEqual([]);
    expect(
      Object.keys(cliTestFolders).filter(
        (folder) => cliTests.some((path) => path.startsWith(`${folder}/`)) === false,
      ),
    ).toEqual([]);
  });

  it("names every test file after its level", () => {
    expect([...cliTests, ...rootTests].filter((path) => levelOf(path) === undefined)).toEqual([]);
  });

  it("keeps the repository checks in a repo folder, and nothing else there", () => {
    expect(
      cliTests.filter((path) => (levelOf(path) === "repo") !== path.startsWith("repo/")),
    ).toEqual([]);
    expect(
      rootTests.filter((path) => levelOf(path) !== "repo" || path.startsWith("repo/") === false),
    ).toEqual([]);
    expect(
      readdirSync(rootTestRoot).filter(
        (entry) => entry.startsWith(".") === false && rootTestEntries.includes(entry) === false,
      ),
    ).toEqual([]);
  });

  it("gives each test file a name no other test file uses", () => {
    const names = [...cliTests, ...rootTests].map((path) => basename(path));
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it("keeps unit tests off the CLI process, the live test layer and temporary machines", () => {
    expect(
      cliTests
        .filter((path) => levelOf(path) === "unit")
        .flatMap((path) => {
          const code = [...testCodeFrom([join(cliTestRoot, path)])];
          return [
            ...new Set(code.flatMap(resolvedImportsOf).filter(isBeyondUnit).map(shown)),
            ...code
              .filter((file) => beyondUnit.calls.test(readFileSync(file, "utf8")) === true)
              .map((file) => `a Bun process call in ${shown(file)}`),
          ].map((target) => `${path} -> ${target}`);
        }),
    ).toEqual([]);
  });

  // The resolution the check above stands on: an import reaches the same module with or without its
  // extension, through the alias, a relative path or the package's exports.
  it.each([
    ["#test/support/tack-world.ts", true],
    ["#test/support/tack-world", true],
    ["../support/tack-process", true],
    ["@tackup/cli/test/tack-process", true],
    ["../../src/bootstrap/application-layer", true],
    ["node:child_process", true],
    ["#test/support/views", false],
    ["../../src/cli/human/text.ts", false],
  ])("finds whether %s is beyond a unit test", (specifier, beyond) => {
    expect(
      isBeyondUnit(resolveImport(join(cliTestRoot, "guide/any.unit.test.ts"), specifier)),
    ).toBe(beyond);
  });
});
