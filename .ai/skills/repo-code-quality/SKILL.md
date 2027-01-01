---
name: repo-code-quality
description: Code and test rules for this repo - test-first loop, explicit comparisons, strict types, deriving facts instead of recomputing them, reusing helpers before writing one and the shared-helper index, a guard with every fix and the duplicate and banned-pattern checks, the questions to answer before a change is ready, JSDoc, test files and support, near-100% coverage. Use when writing, reviewing or editing TypeScript or tests here, before writing a helper, when fixing a bug or a test warning, when one value or label is computed in two places, and before calling a change ready. Where code goes is the tack-cli-architecture skill.
---

# Code quality

All TypeScript and tests in this repo follow these rules. Most code here is written by LLMs: the strictest possible TypeScript and the best possible coverage are the defence against silent regressions, and both are load-bearing.

## Explicit comparisons

Write `value === undefined`, `value === null`, `array.length === 0`, `isEnabled === true`; never `!value`, `if (value)`, `!array.length` or a bare boolean. The lint config agrees: `typescript/no-unnecessary-boolean-literal-compare` is off and `eslint/no-underscore-dangle` allows `_tag`, so neither needs a suppression.

## Declarative array transformations

Return the transformation, never a synchronous `for` loop that fills a result array: `map` when every input gives one output, `filter` to select unchanged inputs, `flatMap` (or `filter` then `map`) when an input gives zero or one output, `reduce` to fold many inputs into one value. Keep a loop only for asynchronous sequencing, early termination, or state no transformation expresses clearly.

## Types

- Prefer `type` over `interface`, and `unknown` over `any`. Strict mode and the options in `tsconfig.base.json` stay on; `noUnusedLocals` and `noUnusedParameters` run in `tsc`, which CI gates.
- Let inference work: `const name = "Ada"`, not `const name: string = "Ada"`.
- Prefer `satisfies` over `as`: it checks the shape and keeps the narrow type. Reserve `as` for unavoidable narrowing; each one is a smell.
- Derive types from values, never duplicate them: `const roles = ["admin", "user"] as const; type Role = (typeof roles)[number];`. Use `as const` for constant objects, and literal unions instead of `enum`.
- Build types from types: `Pick`, `Omit`, `Partial`, `Required`, indexed access, template literal types.
- Model state with discriminated unions, not optional-property blobs. Dispatch exhaustively: `Match` in Effect modules; elsewhere a `switch` whose `default` assigns the value to `const exhaustive: never`.
- Write a type predicate (`value is User`) for reusable narrowing.
- Types do not validate external data: `await response.json() as User` compiles and still breaks. Decode with a schema at every runtime boundary.

## Derive, don't recompute

The same fact computed in two places from different inputs drifts as soon as something affects it and only one computation learns of it; both sides stay typed and covered while they disagree. In order of preference:

1. **Delete one side.** Derive the fact from whatever already produces it.
2. **When you cannot** (different lifecycles, a cache, an external shape to mirror), make the agreement a test: one assertion comparing the two, over a fixture matrix wide enough to hold the case that breaks it.
3. **Never** ship two computations guarded only by their own unit tests.

A name is a claim: `unused`, `complete`, `failed`, `total`, `count` each assert something. When the inputs cannot see everything that would falsify it, derive the value from what can, or weaken the name. In Tack this covers CLI results, package APIs and install plans: a plan's summary derives its counts and status from the same results it displays.

Mandatory in `apps/` and `packages/`. A script keeps one source of truth for each reported value and asserts any required duplicate in its test.

## Reuse first

Before you write a helper, read [references/shared-helpers.md](references/shared-helpers.md): one line per exported function of `packages/definitions/src/shared/` and of the modules the view kit (`apps/cli/src/cli/human/view-kit.ts`) takes helpers from, with its module and the first sentence of its JSDoc. Then search the code for the behaviour, not for the name you would give it: the helper that turns an error into text, pluralises a noun or sorts names may exist under another name. When a helper exists, use it or extend it, and export it when another file needs it. When two layers or two packages need a new one, it goes in one place, never a copy on each side: the `tack-cli-architecture` skill's packages reference names that place. List every helper you add in the pull request description: its name, its home, and why no existing one fits.

- `bun run helpers:reference` regenerates the index, and a repo test fails when it is stale.
- `test/repo/duplicate-functions.repo.test.ts` fails on a function whose body another production file already has, and on a module-local function named like a shared helper; its message names the existing one. Its baseline lists the copies that existed when it was added and may only shrink: remove an entry when you fix it, never add one.

## Ship a guard with every fix

A fix for a defect that could return ships with a guard: a test, a lint rule or a row in a check table that fails when the same defect is written again. When no guard is possible, the pull request says why. This matters most after a review or a sweep of one defect class: fixing the sites found leaves nothing that stops the next copy.

- `test/repo/banned-patterns.repo.test.ts` holds a table of rules a helper owns: a pattern, the files it covers and the helper to use instead, which its failure prints. Each row counts the sites each file still has, and the counts may only shrink. When a fix removes a pattern that could return, add a row.
- An import-shaped rule goes to `eslint/no-restricted-imports` in `.oxlintrc.json`, with a `message`; oxlint has no `no-restricted-syntax`.
- A rule about which module or workspace may import which goes to the layer and charter tests of the `tack-cli-architecture` skill.

## Before a change is ready

Answer these five questions about the diff, each with a file and line, or "nothing found". For a change over about 400 changed source lines, or one that adds a module, a reviewer who did not write it answers them from the diff, and the pull request says what it found and what was fixed.

1. Does a new function repeat one that exists?
2. Is one fact now computed or worded in two places?
3. Is each new module in the layer and the workspace its content belongs to?
4. Do new names use the words of the glossary, `CONTEXT.md`, and none it says to avoid?
5. Does the change include its guard?

## JSDoc

JSDoc documents intent; the signature owns the types. Document every exported function, and an internal one only when a short phrase saves a trip through its logic. Never repeat a type (`@param {string}`, `@returns {Promise<User>}`). Use `@param` and `@returns` for what a value means or how it is read when the type is not enough: union semantics, optional behavior, invariants (`@returns Entries keyed by document id; missing relations are omitted, not null.`).

## Lint, format and dead code

- `oxlint` and `oxfmt` are configured in `.oxlintrc.json` and `.oxfmtrc.json`: correctness and suspicious findings are errors, with type-aware linting. Run the relevant `package.json` script (`format`, `lint`, `typecheck`) before committing, and `bun run check` when a change touches more than one gate.
- CI's `static` job also runs `bun run deadcode` (`knip`, configured in `knip.json`), which `check` does not: run it after deleting or moving files or exports, or changing dependencies. It fails on a file nothing imports, an unused or unlisted dependency, an unresolved import, and an export or exported type no other file imports.
- Export only what another file imports. A helper only tests need lives in a `*.test-support.ts` file beside the module it serves (`route.test-support.ts`); coverage skips those files.
- Suppress a lint rule only with `// oxlint-disable-next-line <rule> -- <reason>`; a suppression without a reason is a bug.

## Test-first loop

Red, green, refactor, mandatory for production code in `apps/` and `packages/`, thin adapters included:

1. **Red.** Write the test for the intended behavior, run it and watch it fail. A test that passes at once is wrong or the behavior exists: investigate before implementing. If you wrote the implementation first, prove the tests bite: mutate it (invert a comparison, weaken `every` to `some`, delete an early return), confirm the specific test you expect fails, then restore; do this per non-obvious branch.
2. **Green.** The minimal implementation that passes.
3. **Refactor** under green tests. Optimize only after profiling shows a need.

A bug fix starts with a failing test that reproduces it. A short exploratory spike is exempt; promoting it into the product restarts test-first.

## Tests

- Place a test beside or near the source it covers, named for the observable behavior; beside a module in `src` it keeps the plain `.test.ts`. A file in `apps/cli/test` sits in the folder of the command it tests and is named after the behavior and its level (`.unit`, `.host`, `.system` or `.repo`): read [references/cli-tests.md](references/cli-tests.md) for the folders, the placement rules and what each level may touch, which a repo test enforces. A test of another level goes to a file of that level. Never name a file after a project phase.
- Test a text view beside it in `apps/cli/src/cli/human/` with the helpers of `human.test-support.ts`. `render.test.ts` holds every operation to the view contract (fits 40, 80 and 120 columns, no ANSI without color); pass long or wide samples to `expectViewContract` instead of checking widths or escapes.
- Render React in reader tests through `testRoot()` from `packages/docs/src/react.test-support.ts`: it owns the act flag, the container and the unmount, and fails a test on an update outside `act()`. Settle async state with its `waitForReact`, never `vi.waitFor`. Start a `react-render-to-markdown` render inside `act()` and await it outside; awaiting inside hangs. Navigate jsdom with cancelable clicks (`{ bubbles: true, cancelable: true }`) through the mocked router, as `packages/docs/src/runtime.browser.test.ts` does.
- Prefer in-process tests (jsdom or node) over a headless browser. CLI tests run with a throwaway `HOME`, `XDG_*` and `TMPDIR` under `mktemp -d`, as `apps/cli/test/docs/reader-shutdown.system.test.ts` does.
- Run them with `bun run test:unit`. Keep `bun run test` warning-free: fix a new stderr warning at its root cause, never with stderr filtering, console suppression, a longer timeout or a sleep. A warning may be a product bug; a product fix ships with a regression test that fails without it.
- A full-suite failure on a loaded machine is a regression only once the failing files also fail alone with one worker (`bun --bun vitest run --no-file-parallelism FILE...`). CI is the source of truth.
- A PR that adds or changes tests reports its CI time against a recent green `main` run.

### One home per tested rule

Each rule is asserted once per test level. A second test of the same rule at the same level is duplication to delete, after naming the test that still asserts it.

1. A schema or codec rejection is asserted in the schema or codec test of its domain module (`domain/**/*-schema.test.ts`, `domain/state/state-codec.test.ts`), not again in a feature test.
2. A store failure mode (busy lock, corrupt file, nothing mutated) is asserted in `platform/state/state.test.ts` and `services/exclusive-lock.test.ts`. A feature keeps at most one wiring test that the failure reaches its outcome.
3. A caller's test uses one representative input of the callee's matrix and asserts what the caller adds: selector resolution, classification, rendering.
4. Two tests that differ by one literal or one fixture slot are one `it.each` table.
5. Fixtures and fakes come from the shared support modules. A new local `withFixture`, skill-text builder, `evidenceFor`, process spawner or host test setup is a review rejection.
6. A test enters through the function production calls. A function only tests call is deleted, not tested.

### Test support

Shared test code lives only in `apps/cli/test/support/`, in the root `test/` folder, in `@tackup/test-kit` (`packages/test-kit`), and in `*.test-support.ts` files beside one module. Extend the module that owns a helper instead of copying it. Tests in `src` and `test` import the CLI kit through the `#test/*` alias of `apps/cli/package.json` (`#test/support/live-test-layer.ts`) at any depth, never a relative `../../test/` path; production code never imports it. Each module has one job; `ls` the folder before writing a helper.

`@tackup/test-kit` holds what the tests of several workspaces share, with no Effect: `folders` (`testFolder`, removed when its test finishes; `scratchFolder`, which returns its `remove` for `beforeAll` or `afterAll`; `withScratchFolder`; `seedFiles`; the `FileTree` record that the CLI kit's `seedSource` takes too) and `texts` (`scriptText`). A workspace lists it in `devDependencies`, and only its tests import it. A test in `apps/` or `packages/` makes a temporary folder through the kit, never with its own `mkdtemp`, and builds a script's text with `scriptText`: two rows of `test/repo/banned-patterns.repo.test.ts` count the sites left. An Effect test takes `fs.makeTempDirectoryScoped`, which its scope removes.

- Seed files as one record keyed by relative path: `testFolder`, `scratchFolder` or `seedFiles`, or `seedSource` in an Effect test.
- Write a file whose assertions name its lines or columns as a joined array of lines, next to those assertions.
- Write a short YAML or Markdown file as one string.
- Build skills, declarations and scripts with their text builders: `skillText`, `declare`, `scriptText`.

The root `test/` folder, the private workspace `@tackup/test`, holds what is not the CLI's: `setup/`, which Vitest runs before any test of any workspace (`build-cli.ts` builds `apps/cli/dist` once; `git-isolation.ts` drops inherited `GIT_*` variables; `outside-repository.ts` starts every test in the temporary folder, so name a repository file from `repositoryRoot`, never from the current folder; `repository-writes.ts` fails a run that leaves a new path in the repository, ignored folders included), and `repo/`, the checks of the whole repository with the scan kit in `support/`: `imports.ts` (`importsOf`, `sourceFilesUnder`, `productionModulesUnder`) and `function-scan.ts` (function bodies and the shared-helper index). Its files import one another by relative path; no other workspace's tests import them.

The main modules of the CLI kit:

- Runners: `tack-process.ts` spawns an isolated Tack (`runTack`, `tackEnvironment`), `host-runner.ts` runs it in process (`runHost`, `runTackInProcess`), `process.ts` runs any other process. `envelope.ts` decodes the envelope; its `expectSuccess` and `expectPartial` assert the exit status, an empty stderr and the run's classification.
- Git: `git.ts` is the fixture Git runner, which refuses a push, remote or clone outside the temporary folder; `fake-git.ts`, `git-remote-fixture.ts`, and `git-shim.ts` (a logging, failing or slow `git` on a spawned Tack's `PATH`).
- Layers and fakes: `live-test-layer.ts`, `faults.ts` (file-system faults and stalls), `forge-provider.ts`, `file-system-contract.ts`.
- Builders and worlds: `source-tree.ts` (`write`, `skillText`, `seedSource`), `state-fixture.ts` (`withStateFixture`, `evidenceFor`), `profile-fixture.ts`, `bundle-fixture.ts`, and the worlds that seed through `seedSource`: `tack-world.ts` (`withTackWorld`, and `onTackWorld`, which also gives the test body the commands and file writes it repeats), `docs-world.ts`, `import-world.ts`, `builtin-world.ts`.

### Coverage

Coverage stays very close to 100%: new code ships with its tests, and a drop is a failing test. `maxUncovered` in `vitest.config.mts` caps the uncovered statements, branches, functions and lines of production source, files no test imports included; CI's `coverage` job fails when a count exceeds it. A change that lowers an uncovered count lowers its budget number by as much; raising one needs a stated reason in the PR.

Measure with `bun run test:coverage` when a change adds meaningful branching or a package boundary: the same tests and gate as CI's shards, in one process; add `--coverage.reporter=html` to see the lines. Do not pass `--coverage` to `bun run test`: it reaches only the eval container tests.

Coverage shows that a line ran, not that two answers agree (see _Derive, don't recompute_). Leave code uncovered only when it is impractical to exercise (permission failures, an immutable filesystem, unreachable defensive branches), with the smallest ignore directive around the minimal region and a one-line reason above it. A skip without a real reason is a bug.

```typescript
// Coverage skip: the process termination path cannot run in the test process.
/* v8 ignore next -- @preserve */
process.exitCode = 1;
```

The v8 provider reads only directives that start with `v8`, `c8`, `istanbul` or `node:coverage`; keep `-- @preserve` so the transform does not strip the comment.
