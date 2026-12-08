# Where a CLI test goes, and what its level may touch

`apps/cli/test` has a folder for each top-level command of `tack --help` that has tests, named after the command's first word: a command group such as `source`, or a command such as `sync`. Other folders hold what no single command owns. `test/repo/test-layout.repo.test.ts` at the repository root enforces both lists below and fails on a test that breaks them. Read them there:
- `cliTestFolders` lists the folders, each with its purpose.
- `beyondUnit` lists what a `.unit` test may not reach.

## Placing a test

1. A `.repo.test.ts` check goes to `apps/cli/test/repo/` when it judges repository files with the CLI's own code or test kit: its command tree through `contracts.ts`, its schemas, `extensionBuiltIns`. Every other check goes to the root `test/repo/`.
2. Any other test goes to the folder of the command whose behaviour it asserts.
3. A rule every command shares, such as parsing, help, the envelope, payloads, dispatch or completion, goes to `cli/`.
4. The shared text-view kit and the view rules across commands go to `human/`. The view of one command goes with that command.
5. A `check` test goes under the group it checks. One that covers every group goes to `cli/`.
6. A new top-level command gets its folder, and its line in the guard's list, with its first test.

A test file's name stays unique across `apps/cli/test` and `test/`: skills and comments name tests by file name.

## Levels

The suffix names the level, and the level says what the test may touch:

| Suffix | The test |
| --- | --- |
| `.unit.test.ts` | runs in process with no CLI process, no live test layer and no temporary machine. It may read checked-in files, use `BunServices` and write a temporary file |
| `.host.test.ts` | runs the host or a feature in process on live layers, usually on a temporary machine |
| `.system.test.ts` | spawns the CLI |
| `.repo.test.ts` | checks repository files |

The guard fails on a `.unit` test that reaches anything in `beyondUnit`. That includes reaching it through the test code the test imports, meaning any module of `apps/cli/test` or a `*.test-support.ts` file, with or without the `.ts` extension. It also includes Bun's process calls, which need no import. The guard does not follow production modules in `src`, whose imports reach the live layers by design. A test that needs one of those is a `.host` test.

## Running one area

`bun --bun vitest run apps/cli/test/<folder>` runs one folder. `bun run test:repo` runs every repository check.
