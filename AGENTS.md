# Tack

Tack is a Bun and Effect monorepo for the `tack` project.

Tack manages explicitly declared, versioned sources of skills, commands, scripts and docs, and links the selected resources into supported coding-agent locations without copying them or hiding ownership.

Read the Vision in [STRATEGY.md](STRATEGY.md) before any product or design decision.

- `apps/cli` contains the `tack` executable and CLI-owned behavior.
- `packages/core` contains the reusable workbench script contract and author-facing helpers.
- `packages/extension-docs` contains the docs extension: its commands, use cases, views and slots.
- `packages/extension-scripts` contains the scripts extension, laid out the same way.
- `packages/docs` contains the docs reader and search that `tack docs serve` runs.
- `evals` contains internal Docker-only agent evals; it is a private workspace that releases never include.

## Install Tack and deliver this repository's skills

The root `tack.yaml` declares the skills in `.ai/skills` as the source `tack-repo`. Deliver them with
the installed `tack`, from the root of the checkout:

1. Check Tack with `tack --version` and `tack doctor`. When `tack` is missing, install this checkout
   with `bun run install:local`, as [CONTRIBUTING.md](CONTRIBUTING.md#run-your-changes) describes.
2. When links into `.ai/skills` that Tack did not make sit in the agent folders, remove them first.
   Tack does not replace links it did not make and reports them as `foreign-destination`.
3. Run `tack source`. When no `tack-repo` source is listed, run `tack source add "$PWD"`, read the
   preview, then run it with `--apply`. Register
   one checkout only: each checkout of this repository is another `tack-repo` source, and the skill
   names then clash.
4. Run `tack project`. When no project holds this checkout, run `tack project add tack`, read the
   preview, then run it with `--apply`: it registers the checkout and links its skills. After you
   add a worktree, run `tack project refresh --project tack --apply`, then step 5.
5. After a new or renamed skill, a new worktree or another change such as a pick, run
   `tack sync --project tack`, read the preview, then run `tack sync --project tack --apply`. A
   checkout that step 4 just added needs no sync. Run `tack sync --user --apply` when `tack doctor`
   reports the built-in skills as not linked.
6. Confirm with `tack status --project tack`. After you edit a skill, run `tack source check "$PWD"`. The
   links point into the registered checkout, so an edit there needs no sync. A new or renamed
   skill does.

To test a change to Tack itself, run the checkout's build as `bun tack` with a throwaway `HOME` and
`--state-dir`, as [CONTRIBUTING.md](CONTRIBUTING.md#run-your-changes) shows. Do not run `bun tack`
against the real `~/.tack`: it would link your agents' built-in skills into this checkout.

## This repository is public

Pull request text, commits, branch names, fixtures and docs must not contain absolute paths of the
author's machine, usernames, private repository names, internal tooling names, or the names or
roles of the people or agents who direct the work. Use neutral paths such as `/Users/ada` and
public links only. The `public-repo` skill in `.ai/skills` holds the full rules.

## Pull request screenshots

A PR with a user-visible change (terminal output, reader, explorer, website) includes before and
after screenshots. An internal-only change skips them. Add the media to the orphan branch
`pr-assets` under `pr-<number>/`, as new commits: never rewrite, merge or delete that branch. Link
each file from the PR body with a commit-pinned URL:
`https://github.com/nclsndr/tack/blob/<commit-sha>/pr-<number>/<file>?raw=true`.

<!-- gortex:communities:start -->

## Community Skills

| Area                              | Description  | Explore                                                |
| --------------------------------- | ------------ | ------------------------------------------------------ |
| Src Figures 40 Dirs               | 1333 symbols | `analyze(operation:"communities", id:"community-785")` |
| Cli Human 17 Dirs                 | 965 symbols  | `analyze(operation:"communities", id:"community-136")` |
| Features Reconciliation 28 Dirs   | 643 symbols  | `analyze(operation:"communities", id:"community-204")` |
| Features Imports 43 Dirs          | 533 symbols  | `analyze(operation:"communities", id:"community-784")` |
| Evals Src 10 Dirs                 | 514 symbols  | `analyze(operation:"communities", id:"community-813")` |
| Src Figures 2 Dirs                | 342 symbols  | `analyze(operation:"communities", id:"community-864")` |
| Features Imports 19 Dirs          | 274 symbols  | `analyze(operation:"communities", id:"community-780")` |
| Demo Machine 8 Dirs               | 231 symbols  | `analyze(operation:"communities", id:"community-758")` |
| Reader Src 5 Dirs Readerlayout    | 219 symbols  | `analyze(operation:"communities", id:"community-911")` |
| Domain Bundles 14 Dirs            | 173 symbols  | `analyze(operation:"communities", id:"community-789")` |
| Imports Providers 4 Dirs          | 170 symbols  | `analyze(operation:"communities", id:"community-174")` |
| Reader Src 15 Dirs                | 167 symbols  | `analyze(operation:"communities", id:"community-788")` |
| Reader Src 18 Dirs                | 162 symbols  | `analyze(operation:"communities", id:"community-790")` |
| Cli Test 23 Dirs                  | 144 symbols  | `analyze(operation:"communities", id:"community-778")` |
| Cli Explorer 1 Dirs Foldersummary | 143 symbols  | `analyze(operation:"communities", id:"community-782")` |
| Cli Stepkey                       | 139 symbols  | `analyze(operation:"communities", id:"community-68")`  |
| Reader Src 5 Dirs From            | 138 symbols  | `analyze(operation:"communities", id:"community-844")` |
| Platform Execution 6 Dirs         | 133 symbols  | `analyze(operation:"communities", id:"community-496")` |
| Core Src 3 Dirs                   | 127 symbols  | `analyze(operation:"communities", id:"community-822")` |
| Reader Src 6 Dirs                 | 126 symbols  | `analyze(operation:"communities", id:"community-768")` |

<!-- gortex:communities:end -->
