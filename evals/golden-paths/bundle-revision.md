---
id: bundle-revision
version: 1
status: draft
guide: none
captured: 2026-12-15 · replayed with the checkout's build · no session captured
tags: [golden:bundle-revision]
---

# Move a project to a new bundle revision

A bundle is a content snapshot of a profile's skills. Its publisher deletes a skill and exports a new revision; the project follows only when that revision is applied. The last revision applied decides every link. It is a draft: the `author-tack-profiles` skill teaches the apply, and no `tack guide` section teaches the move between revisions. The eval task `bundle-revision` verifies S1. No eval task verifies S2. `evals/tasks/skill-deletion/bundle-matrix.test.ts` verifies the matrix.

## Intents

- **I1, take the new revision.** "Here is the new CI bundle, switch this project to it", "update our skills bundle".
- **I2, start over.** "I reset Tack, put the bundle back".

## Starting states

Every state starts from `~/.claude`, `tack init`, the Git repository `~/code/app`, registered as `app`, and two revisions of one bundle in the home folder. `ci-1.tar.gz` holds the skills `release`, `review` and `triage-issue`. `ci-2.tar.gz` drops `triage-issue` and brings `write-changelog`. The source they were exported from is not registered.

- **S1, on the first revision.** `tack bundle apply ~/ci-1.tar.gz --project app --target-root ~/code/app --apply`.
- **S2, after a reset.** S1, then `tack state reset --apply`, `tack init` and `tack project add app --apply`.

## Paths

### S1 × I1: take the new revision

Target 3 calls, ceiling 5.

1. Load the `author-tack-profiles` skill. It says that an earlier application needs `--force`.
2. `tack bundle apply ~/ci-2.tar.gz --project app --target-root ~/code/app --force`. Checkpoint: `✓ success`, the members of the new revision, and `remove  .claude/skills/triage-issue` with the reason `deselected`. `Bundle revisions` lists the first revision with `remove`, as nothing refers to it any more. Say which skills leave, which join, and that the others move to the new snapshot. No stop: the request names the revision.
3. The same command with `--apply`. Reply with the skills that left and joined, and the way back: the same command with `~/ci-1.tar.gz`, which needs that file, as Tack no longer keeps the first revision.

### S2 × I2: the same bundle after a reset

Target 3 calls: load the skill, then preview `tack bundle apply ~/ci-1.tar.gz --project app --target-root ~/code/app` and apply it, without `--force`, as on a new machine.

## Matrix

What Tack keeps after each command, in the order one machine runs them. "Kept" is three facts that agree in every row: the revisions with a payload folder in `bundles/` of the state directory, the ones registered as sources, and the ones whose skill names `tack catalog` lists.

| After                                                                               | Links lead into | Kept |
| ----------------------------------------------------------------------------------- | --------------- | ---- |
| `tack bundle apply` of revision 1                                                   | 1               | 1    |
| `tack bundle apply --force` of revision 1 again                                     | 1               | 1    |
| `tack bundle apply --force` of revision 2, which drops `triage-issue`               | 2               | 2    |
| `tack bundle apply --force` of revision 1, to roll back                             | 1               | 1    |
| `tack project remove app --apply`                                                   | none            | none |
| The project added again, revisions 1 and 2 applied, then `tack state reset --apply` | none            | none |
| `tack bundle apply` of revision 1, after `tack init` and the project added          | 1               | 1    |

With two projects on revision 1, revision 2 applied in one of them keeps both: the other project's links still lead into revision 1. Once the second project moves too, only revision 2 stays.

## Never

- `tack sync` to move between revisions: it keeps the revision that was applied.
- `--force` against `profile-bundle-identity`: it does not bypass the refusal.
- Registering the source the bundle came from to get its newer skills: the project keeps the bundle's snapshot.
- `tack state reset` before a new revision: S2 is what it leads to.

## End state

- S1: no link to `triage-issue`; `write-changelog`, `release` and `review` linked into the second revision.
- S1: `tack --json status --project app` has the status `success`, and `tack --json profile` lists `ci` as applied to `app`.
- S2: `triage-issue`, `release` and `review` linked into the first revision.

## Gaps

- Shipped, findings 2 and 4: `tack bundle apply`, `tack project remove` and `tack state reset` remove a revision once nothing refers to it, so the same bundle applies again after a reset.
- Not shipped: a refusal without `--force` does not say that the bundle is another revision of the applied one.
