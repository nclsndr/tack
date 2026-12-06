# CI

`ci.yml` runs on every pull request into `main`, on every push to `main`, and on demand from the
Actions tab. A pull request ran CI on its merge with `main` as `main` was then, so two pull requests
that each pass alone can still fail together once both are merged: the run on `main` catches that.
A new push to a pull request or to `main` cancels the run still going on it.

## Jobs

```text
changes ──┬── static ─────────┐
          ├── test (1..4/4) ──┼── coverage
          └── gates ──────────┘
```

| Job        | What it runs                                                                                                        | When it runs                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `changes`  | The branch-name check on a pull request, then `scripts/ci/scope.ts`, which sets the `suite` and `gates` outputs     | Always                                                             |
| `static`   | `format:check`, then `lint`, `typecheck`, `deadcode`, `website:build` and `test:eval`, or only `test:repo`           | Always. Only `format:check` and `test:repo` when `suite` is false  |
| `test`     | `test:unit` with coverage, split into 4 shards. Each shard uploads a coverage blob                                  | When `suite` is not false                                          |
| `gates`    | The runtime gates (Node, Bun), then the package gates (Node 24, Bun, newest Node 22) on one runner                   | When `gates` is not false                                          |
| `coverage` | Fails if another job failed or was cancelled, then merges the shard blobs and checks the uncovered budget           | Always, unless the run was cancelled. Skips the merge without `suite` |

`changes` takes about 6 seconds and needs no `bun install`. The other jobs wait for it so that they
can skip before starting a runner.

## Scope

`scripts/ci/scope.ts` diffs the pull request's merge commit against its first parent, the base
branch, and classifies the changed files:

| Changed files                                                      | `suite` | `gates` | What runs                                                            |
| ------------------------------------------------------------------ | ------- | ------- | -------------------------------------------------------------------- |
| Guidance documents only                                            | false   | false   | `changes`, `static` (`format:check` and `test:repo`), `coverage`     |
| Only `evals/`, `apps/website/` and guidance documents               | true    | false   | Everything except `gates`                                            |
| Anything else, no changed file, a push to `main` or a manual run    | true    | true    | Everything                                                           |

The guidance documents are `AGENTS.md`, `CONTRIBUTING.md`, `CONTEXT.md`, `README.md`, `SECURITY.md`,
`STRATEGY.md`, `.github/pull_request_template.md`, this file and everything under `.ai/`. A path matches
only at that exact place: `apps/cli/README.md` or `packages/core/AGENTS.md` runs everything.

They do not skip every check: `test:repo` (the `apps/cli/test/*.repo.test.ts` files) checks that
the guides and skills name only real commands and flags and use current wording. That is why a
guidance-only pull request still runs it in `static`.

## Why `coverage` is the only required check

`main`'s ruleset requires `coverage` alone. It waits for every other job and fails when any of them
failed or was cancelled. A job skipped by its `if:` counts as passed. So one required check covers
the whole run, and a new or renamed job needs no ruleset change.

Do not add `paths` or `paths-ignore` to the trigger. A workflow that does not start never reports
`coverage`, and the pull request can never merge. Skip work inside the run instead, through `changes`.

## Changing the skip set

1. Find what reads the path before adding it: `git grep` its name across tests, `scripts/`,
   `package.json` scripts, `knip.json`, the website config and the package build. A path that a
   test, build, package or workflow reads stays out of the set, unless the guidance-only path runs
   that reader too, as it runs `test:repo`.
2. Add a case to `scripts/ci/scope.test.ts` first and watch it fail, then add the path to
   `guidanceFiles` or `guidanceFolders` in `scripts/ci/scope.ts`.
3. Keep anything you are unsure about out of the set: running more is safe, skipping a reader is
   not.
4. A pull request that changes `ci.yml` or `scripts/ci/scope.ts` runs everything, so it does not exercise
   the skip. To see the skip, push a throwaway base branch that has the change and lists itself in
   `pull_request.branches`, then open a guidance-only pull request against it.

## Releases

```text
release.yml ── check ── gates ── prepare    opens the version pull request

release-tag.yml ── tag          tags the merged commit, then starts publish.yml at the tag

publish.yml ── build release ─────────────┬── publish ── verify (8 runners) ── promote ── GitHub Release
            └── check Experimental build ─┘            └── verify Experimental build ── report
```

| Workflow | Starts | What it does |
| --- | --- | --- |
| `release.yml` | By hand, with the branch and a bump | Refuses what must not be released (`scripts/release/check.command.ts`), gates the packages, opens the version pull request |
| `release-tag.yml` | A push that changes `package.json` on `main` or `release/*` | Tags a commit that merged a version pull request, and starts `publish.yml` at the tag. Any other push ends with `No tag` |
| `publish.yml` | At a `v*` tag, or when `experimental-build.yml` finishes | The only workflow npm trusts. Publishes docs, then cli |
| `experimental-build.yml` | The label `publish-experimental` on a pull request of this repository | Builds and packs the pull request, with no secret and no `id-token` |

**Trusted publishing.** npm has no token. Each package names `publish.yml` and an environment: `npm` (runs at a `v*` tag, `npm publish` and `npm dist-tag`) for a release, `npm-experimental` (runs on `main`, `npm publish` only) for an Experimental build. Renaming the workflow file or an environment breaks publishing until npm is told.

**The job with `id-token`** downloads the tarballs and calls npm. It installs nothing from the repository and runs none of its code.

**Experimental builds.** `publish.yml` runs from the default branch, not from the pull request, and checks what the pull request built before it publishes: the run is of `experimental-build.yml`, the commit is the head of an open pull request of this repository that has the label, and both packages carry that commit's version, no lifecycle script and only public access.

**Run again.** A release that fails can run again as it is. A published version is skipped when npm has the bytes built here, and fails when they differ. `verify` failing leaves `latest` where it was, and that version stays unused: release the next patch.

The release workflows restore no cache, so a cache that another run wrote cannot reach a release.

## Website previews

```text
website-preview.yml ── build ── deploy ── report on the pull request
```

| Job | What it runs | Permissions |
| --- | --- | --- |
| `build` | `bun install` and `website:build` on the pull request's head, then uploads `apps/website/dist` and `apps/website/functions` | `contents: read`, no secret |
| `deploy` | `wrangler pages deploy` of what `build` uploaded to the Pages project `tack-website`, on the pull request's branch | None. The secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, in that step only |
| `report on the pull request` | Posts or updates one comment with the preview address, or with the run when the deploy failed | `pull-requests: write` |

**When it runs.** On a pull request into `main` from a branch of this repository that carries the
label `preview-website`: when the label is added, and on each push or reopen while it is on. A fork's
pull request never runs it. A newer push cancels the run still going on the same pull request.

**Production.** Cloudflare Pages deploys `main` through its Git integration, not through this
workflow. Its branch control builds no preview, so a pull request without the label deploys nothing.

**The token stays away from the pull request's code.** `deploy` checks out nothing and installs
nothing from the repository: it runs Wrangler, pinned to one version through `npx`, on the files
that `build` uploaded. Wrangler compiles `functions/` as the Git integration does, without running it.

## Actions

Every action in this folder, CI's included, comes from its publisher (`actions`, `oven-sh`) and is pinned to the commit of its latest release, with the release in a comment. To update one, take the commit its new release tag names in the action's own repository, and read that major's breaking changes.
