# Workspaces and what each may depend on

The root `package.json` lists the workspaces. The charter below gives each one row. `test/repo/workspace-charter.repo.test.ts` reads its "May depend on" column, so this table is the rule: edit it and the test follows.

The root `test/` folder is the private workspace `@tackup/test`: its checks of the whole repository read any workspace's files, and import a module of another workspace by path only where the charter test lists it. The `repo-code-quality` skill says what it holds.

## The charter

"May depend on" names workspace packages only; npm packages are each workspace's own business.

| Workspace | Owns | May depend on | Must not contain | Publishes |
| --- | --- | --- | --- | --- |
| `packages/definitions` | The contracts the core and the extensions share: command specs, the builder's two halves, the extension host and slot types, and pure helpers in `shared/` | nothing | I/O, Node built-ins, an npm package other than `effect`, an extension's implementation | no; inlined into `@tackup/cli` and `@tackup/docs` |
| `packages/core` | The script API that scripts run against | nothing | any import: a script loads the module alone under Node or Bun | no; built into `@tackup/cli` |
| `packages/agent-kit` | What Tack hands to agents: the prompts the website and the evals share | nothing | code that reads or writes anything | no |
| `packages/docs` | The docs reader and the search that `tack docs serve` runs | `@tackup/definitions`; `@tackup/test-kit` in tests | the CLI or an extension; a Node built-in or a workspace package in the browser app (`packages/docs/src/architecture.test.ts`) | `@tackup/docs` |
| `packages/extension-docs` | The docs extension: its commands, use cases, views and slots | `@tackup/definitions`, `@tackup/docs`; `@tackup/test-kit` in tests | the CLI, the other extension | no; inlined into `@tackup/cli` |
| `packages/extension-scripts` | The scripts extension: run, show, history and editor types | `@tackup/definitions`, `@tackup/core`; `@tackup/test-kit` in tests | the CLI, the docs reader, the other extension | no; inlined into `@tackup/cli` |
| `packages/test-kit` | The test helpers the tests of several workspaces share: temporary folders, file seeds, script texts | nothing | production code, Effect, a workspace package | no |
| `apps/cli` | The `tack` executable | `@tackup/definitions`, `@tackup/docs`, `@tackup/extension-docs`, `@tackup/extension-scripts`; `@tackup/test-kit` in tests | an extension package outside `bootstrap`, the reader outside tests (`architecture-boundaries.repo.test.ts`) | `@tackup/cli` |
| `apps/website` | The landing page and the public docs | `@tackup/cli`, `@tackup/agent-kit` | a copy of the CLI's behaviour: the demo runs the CLI's browser core, `@tackup/cli/core` | no; deployed as the site |
| `evals` | The Docker-only agent evals | `@tackup/agent-kit`, `@tackup/cli` | anything a release ships | no |
| `scripts` | Build, gates, release, versioning and generated files | nothing | product behaviour | no |
| `test` | The checks of the whole repository, their scan kit, and the Vitest setup the tests of every workspace run | `@tackup/definitions`, `@tackup/docs`; `@tackup/test-kit` in tests | a helper another workspace's tests import: it goes to `@tackup/test-kit` | no |

`scripts/package/build.command.ts` builds the two published packages.

## What may import what

- A workspace imports another only through a dependency its `package.json` declares, and only through a path the target's `exports` names: `@tackup/docs/server`, never `../../packages/docs/src/server.ts` and never a `tsconfig.json` alias into its files.
- Inside `apps/cli`, the six layers of the skill's `SKILL.md` decide; [layers.md](layers.md) lists the tests that enforce them. Inside `packages/docs`, its `src/architecture.test.ts` decides. Inside `definitions`, `extension-docs`, `extension-scripts` and `test-kit`, the layer tables of `test/repo/package-layers.repo.test.ts` decide: each layer's members, the layers below it may import, and the npm packages it may load.
- A Tack script (`*.script.ts`) imports the script API as `@tackup/cli`, the name Tack provides it by when the script runs; the exports rule skips it.
- `scripts` reads a few dependency-free modules of other workspaces by path: `release` jobs install no dependency. The charter test lists each such import; a new one needs its reason there.

## Layers inside a package

A package over about 2,000 lines of source gets a layer table, lowest layer first, and the test fails on a large package without one. The tables and the reason for each layer sit in the test. When a layer test fails:

- **An upward import** means the module belongs higher, or what it imports belongs lower. Move the shared piece down, as `extension/ids.ts` sits with `shared/`, rather than allowing the edge.
- **A module in no layer** is a new file or folder: add it to the layer its content belongs to.
- **A package a layer may not load**, such as Node in a view, means the code belongs in the layer that may load it: `platform/` for Node and the script API.
- The `baseline` lists upward imports still to fix. It only shrinks: a fix deletes its line.

## Where a shared helper goes

In the lowest module both callers may already import, never in a new package for one helper. Look for an existing one first, as the `repo-code-quality` skill says.

| Callers | Home |
| --- | --- |
| Two CLI layers | The lower layer; pure code goes to `domain` |
| The CLI and an extension, or the two extensions | `@tackup/definitions`, folder `shared/`, whose `index.ts` says what belongs there |
| The docs extension and the reader | A module that `@tackup/docs` exports |
| The website and the evals | `@tackup/agent-kit` |
| A `release` script and a workspace | A dependency-free module of that workspace, listed in the charter test |
| The tests of two workspaces | `@tackup/test-kit`, a dev dependency of each |

## A new workspace

A new workspace needs a row in the charter and a bullet in [decisions.md](decisions.md) under "Decisions to keep" that says why a folder in an existing package is not enough. Name its package `@tackup/<name>`, published or private. The charter test fails on a workspace with no row, and on a row with no workspace.

## What the charter test asserts

| Rule | Test (in `workspace-charter.repo.test.ts`) |
| --- | --- |
| Each workspace has one row, each row a workspace | `gives every workspace one row in the charter` |
| A declared `@tackup/*` dependency is one its row allows | `declares only the workspace dependencies its row allows` |
| An imported `@tackup/*` package is a declared dependency | `imports only the workspace packages it declares` |
| An import of a workspace package names a path its `exports` lists | `imports a workspace package only through a path its exports name` |
| No relative import or `tsconfig.json` alias reaches into another workspace | `reaches no other workspace's files by path` |
| `@tackup/test-kit` is a dev dependency, and only test code imports it | `keeps the test kit a dev dependency that only tests import` |

The path test holds two lists. `allowedPaths` are the imports by path that stay, each with its reason. `pathBaseline` are the ones still to fix: a new one fails the test, and so does a listed one that no longer exists, so a fix deletes its line and the list only shrinks.
