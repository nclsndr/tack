# Contributing to Tack

This guide covers working on Tack itself: setup, checks, tests, branches and pull requests, and where
each kind of documentation lives. To install and use Tack, read the [README](README.md).

## Set up a checkout

Tack is a Bun and Effect monorepo. Use the Bun version that `packageManager` declares in
[package.json](package.json), then install the dependencies from the lockfile:

```sh
bun install --frozen-lockfile
```

The workspaces are `apps/cli` (the `tack` executable), `apps/website` (the landing page and public
docs), `packages/core` (the script API), `packages/definitions` (the command specs and
contracts that the CLI's core and its extensions share), `packages/extension-docs` (the docs
extension: its commands, use cases, views and slots), `packages/extension-scripts` (the scripts
extension, laid out the same way), `packages/docs` (the docs reader and
search), `packages/agent-kit` (what Tack hands to agents, starting with the prompts, shared by the website and evals), `scripts` (build, release and
maintenance scripts) and `evals` (Docker-only agent evals, a private workspace that releases never
include).

The repository's own agent skills live in `.ai/skills`. The root `tack.yaml` declares them, and
Tack delivers them into your agents' folders: [AGENTS.md](AGENTS.md) gives the steps.

## Run your changes

Run the checkout's CLI from source with `bun tack`. When you test Tack itself, give every run a
throwaway home and state directory, so that it never reads or changes your real `~/.tack` or agent
folders:

```sh
scratch=$(mktemp -d)
HOME="$scratch" bun tack --state-dir "$scratch/state" state init
HOME="$scratch" bun tack --state-dir "$scratch/state" catalog
```

To install a checkout as the global `tack`, run `bun run install:local` in it. On a clean `main` it
fast-forwards from `origin` first. It then builds the npm package, packs it and installs the tarball
with `npm install --global`, exactly as npm users get it. `npm_config_prefix` selects another global
prefix. The script is for maintainers and is not part of the package.

## Checks

`bun run check` runs the format check, lint, type check and every test suite. CI runs these gates
on each pull request, together with dead-code detection, the website build, the coverage budget and
runtime and package gates. It skips the runtime and package gates when a pull request
changes only `evals/` or `apps/website/`. It does not run on `main` after a merge; run it there from
the Actions tab when needed. CI is the source of truth. Narrower commands:

| Command                        | What it does                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| `bun run format`               | Formats the files `format:check` covers. `bun run format:check` only reports.             |
| `bun run lint`                 | Runs `oxlint` with type-aware rules. `bun run lint:fix` applies the safe fixes.           |
| `bun run typecheck`            | Type-checks every workspace and the evals.                                                |
| `bun run deadcode`             | Runs `knip`: unused files, exports, types and dependencies. CI runs it; `check` does not. |
| `bun run test:unit`            | Runs the Vitest suites.                                                                   |
| `bun --bun vitest run FILE...` | Runs the named test files.                                                                |
| `bun run test:eval`            | Runs the eval container script tests with `bun test`.                                     |
| `bun run test:coverage`        | Runs the unit suites with coverage and enforces the coverage budget.                      |
| `bun run website:build`        | Builds the website. CI runs it; `bun run website:dev` serves it locally.                  |

Run `deadcode` after you delete or move files or exports, or change dependencies.

## Tests

Write the test first, watch it fail, then make it pass. The `repo-code-quality` skill in
[.ai/skills](.ai/skills/repo-code-quality/SKILL.md) holds the full rules for code and tests.

- Name a test file in `apps/cli/test` after the behavior it tests and its level:
  `.system.test.ts` spawns the CLI, `.host.test.ts` runs the host or a feature in-process,
  `.unit.test.ts` touches neither, and `.repo.test.ts` checks repository files. A test beside its
  module in `src` keeps the plain `.test.ts`.
- Shared test helpers live in `apps/cli/test/support/`, or in a `*.test-support.ts` file beside the
  module they serve. A test imports them through the `#test/*` alias, as
  `#test/support/live-test-layer.ts`, from any folder. Production code never imports `#test/`.
- Keep `bun run test` free of warnings.

Coverage is an uncovered-items budget: `maxUncovered` in [vitest.config.mts](vitest.config.mts) caps
the statements, branches, functions and lines of production source that may stay uncovered. CI's
`coverage` job fails when a count goes over it. A change that lowers an uncovered count lowers the
matching number by the same amount. Raising a number needs a stated reason in the pull request.

A change to the CLI, the source format or the reader's figure components also updates the built-in
skills in the same pull request. The `maintain-tack` skill in
[.ai/skills](.ai/skills/maintain-tack/SKILL.md) names what to update and how to compare it.

## Versions

Every package shares one plain SemVer `0.y.z` version. Below 1.0, `z` is a non-breaking release and
`y` a breaking one. The release workflow sets the version; `bun run version:set <0.y.z | patch |
minor>` sets it by hand, in the manifests and `bun.lock`. A new commit needs no bump. `bun run check`
fails when a manifest or the lock disagrees.

## Releases

Two packages go to npm, `@tackup/cli` and `@tackup/docs`, always at the same version.
[The workflow README](.github/workflows/README.md#releases) explains the jobs.

1. In the Actions tab, run **Release** on the branch to release, with the bump: `patch`
   (non-breaking) or `minor` (breaking). It refuses a patch when a commit since the last tag is
   breaking, and any release while another one is open.
2. It opens a pull request `chore(release): vX.Y.Z`. Press **Approve workflows to run** on it, wait
   for `coverage` and squash-merge it.
3. The merged commit gets the tag, and **Publish** starts at that tag. It publishes both packages
   under `next`, installs them from the registry on Node 24 and Bun, then moves `latest` and
   writes the GitHub Release. A failed publish can run again from the Actions tab, at the tag.

## Experimental builds

To try a pull request from this repository, add the label `publish-experimental`. It publishes both
packages at a version such as `0.1.1-exp.pr140.g2cc0baa` under the dist-tag `exp`, comments the
install command and removes the label. Adding it again publishes a newer commit. It never moves
`latest` or `next`, and a pull request from a fork never publishes. Experimental versions stay on
npm: deprecate them by hand once a release supersedes them.

## Website previews

A pull request gets no website preview by default. To see its website, add the label
`preview-website`: it deploys a preview to Cloudflare Pages and comments its address. Each push
deploys again while the label is on; remove the label to stop. A pull request from a fork never
deploys. `main` deploys to production on each push.

## Branches, commits and pull requests

- Name a branch `<type>/<short-name>`, such as `fix/sync-preview`. CI's `changes` job enforces
  `^(feat|fix|refactor|perf|test|docs|ci|build|chore|revert)/[a-z0-9._-]+$`.
- Write commit messages and pull request titles as
  [Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`, such as
  `fix(cli): ...` or `docs: ...`. Mark a breaking change with `!`, such as `feat(cli)!: ...`.
- Keep history linear. Update a branch with `git rebase` or `git pull --rebase`, and never create a
  merge commit. Pull requests land on `main` as a squash or a fast-forward.
- Open the pull request against `main`. Fill in the sections of the
  [template](.github/pull_request_template.md): **Why** (the need, in plain words), **What** (the
  change at a glance), **Related to** (issues and pull requests, or "none") and **Details** (design
  notes, tests run, risks and follow-ups).
- A pull request is ready when every CI job is green.

## Where documentation lives

| Path                                   | Content                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| `README.md`                            | What Tack is, how to install it, and links to the docs on [tackup.dev](https://tackup.dev). |
| `apps/website/docs/docs`               | The user docs: get started, guides and the reference for every command and file format.     |
| `apps/website`                         | The landing page and public docs; its [README](apps/website/README.md) explains the layout. |
| `apps/cli/README.md`                   | The CLI package: how to run, build and test it, and where its code lives.                   |
| `packages/docs/README.md`              | The docs reader's internals: routes, figures, icons, the browser reader and search.         |
| `packages/core/README.md`              | The script API.                                                                             |
| `packages/definitions/README.md`       | The command builder's contracts.                                                            |
| `packages/extension-docs/README.md`    | The docs extension: its commands, use cases, views and slots.                               |
| `packages/extension-scripts/README.md` | The scripts extension: its commands, use cases, views and slots.                            |
| `apps/cli/src/builtins/skills`         | The built-in skills that ship with Tack and teach agents to use it.                         |
| `packages/extension-*/builtin`         | The built-in skills and guide sections each extension ships while it is on.                 |
| `.ai/skills`                           | Skills for agents that work on this repository.                                             |
| `STRATEGY.md`                          | The vision: read it before a product or design decision.                                    |
| `CONTEXT.md`                           | The domain glossary.                                                                        |
| `AGENTS.md`                            | The project instructions every agent session loads.                                         |

## Code of conduct

People and their agents are welcome here, and the human who runs an agent answers for what it posts.
Read the [code of conduct](CODE_OF_CONDUCT.md).

## Security

Do not report a vulnerability in a public issue or pull request. Follow [SECURITY.md](SECURITY.md).
