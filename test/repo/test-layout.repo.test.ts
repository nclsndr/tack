import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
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
  sync: "`sync`, and the batches a kill interrupts",
  version: "`--version`",
} as const;

/** What the root `test/` folder holds: the repository checks, their kit and the shared setup. */
const rootTestEntries = ["repo", "setup", "support", "tsconfig.json"];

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
};

const cliTestRoot = join(repositoryRoot, "apps/cli/test");
const cliKit = join(cliTestRoot, "support");
const rootTestRoot = join(repositoryRoot, "test");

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
 * What one file of CLI test code imports: an absolute path for the `#test/*` alias and a relative
 * import, the specifier itself for a package.
 */
const resolvedImportsOf = (path: string) =>
  importsOf(path).map((specifier) =>
    specifier.startsWith("#test/") === true
      ? join(cliTestRoot, specifier.slice("#test/".length))
      : specifier.startsWith(".") === true
        ? resolve(dirname(path), specifier)
        : specifier,
  );

/** Whether an import is test support a test reaches through: the CLI kit or a `.test-support.ts`. */
const isTestSupport = (target: string) =>
  (target.startsWith(`${cliKit}/`) === true || target.endsWith(".test-support.ts") === true) &&
  existsSync(target) === true;

/** Every import these files make, and those of the test support they reach, resolved. */
const reachedFrom = (
  files: ReadonlyArray<string>,
  seen: ReadonlySet<string> = new Set(),
): ReadonlySet<string> => {
  const fresh = [...new Set(files.flatMap(resolvedImportsOf))].filter(
    (target) => seen.has(target) === false,
  );
  const reached = new Set([...seen, ...fresh]);
  const support = fresh.filter(isTestSupport);
  return support.length === 0 ? reached : reachedFrom(support, reached);
};

/** Whether a resolved import is one a `.unit` test may not reach. */
const isBeyondUnit = (target: string) =>
  beyondUnit.kit.some((module) => target === join(cliKit, module)) ||
  beyondUnit.source.some((folder) => target.startsWith(join(repositoryRoot, folder)) === true) ||
  beyondUnit.packages.includes(target);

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
        .flatMap((path) =>
          [...reachedFrom([join(cliTestRoot, path)])]
            .filter(isBeyondUnit)
            .map((target) => `${path} -> ${target.replace(`${repositoryRoot}/`, "")}`),
        ),
    ).toEqual([]);
  });
});
