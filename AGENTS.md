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
