---
id: skill-deleted-in-source
version: 1
status: draft
guide: none
captured: 2026-12-15 · replayed with the checkout's build · no session captured
tags: [golden:skill-deleted-in-source]
---

# Clean up after a skill deleted in its source

The maintainer of a source deletes a skill, and a `git pull` brings the deletion to this machine. Each link to the skill then leads nowhere until the next sync. A default skill needs only that sync. A picked one also leaves its pick behind, which fails every sync until it is removed. It is a draft: no `tack guide` section teaches it. The eval task `deleted-default-skill` verifies S1 and `deleted-picked-skill` verifies S2. No task verifies S3.

## Intents

- **I1, clean up.** "team-skills dropped triage-issue, fix the broken link", "tack sync complains since I pulled team-skills".

## Starting states

Every state starts from `~/.claude`, `tack init`, a source `team-skills` at `~/code/team-skills` with the default skills `release` and `review`, and the Git repository `~/code/app`, registered as `app` with its links synced.

- **S1, a default skill.** `team-skills` also has the default skill `triage-issue`, linked in `app`. Its folder is then deleted.
- **S2, a picked skill.** `team-skills` also has the opt-in skill `draft-changelog`, with `tack pick include team-skills:skill:draft-changelog --project app` and `tack sync --project app --apply`. Its folder is then deleted.
- **S3, a picked skill, already synced.** S2, then `tack sync --project app --apply`. The link is gone and the pick is not.

## Paths

### S1 × I1: a default skill

Target 3 calls, ceiling 4.

1. Load the `use-tack` skill.
2. `tack sync --project app`. Checkpoint: `✓ success`, `1 to remove`, and `remove  .claude/skills/triage-issue` with the reason `source-missing`. Say that the source no longer has the skill and that only its link goes. No stop: the request covers the removal.
3. `tack sync --project app --apply`. Checkpoint: `1 action applied`. Reply with the skill that left, and that a sync links it again if the source brings it back.

### S2 × I1: a picked skill

Target 4 calls, ceiling 6.

1. Load the `use-tack` skill.
2. `tack pick remove team-skills:skill:draft-changelog --project app`. It writes at once. No stop: the person said that they no longer need the skill. Otherwise say first that the pick links the skill again if it comes back, and ask whether to keep it.
3. `tack sync --project app`. Checkpoint: `✓ success` and `1 to remove`, for `draft-changelog`.
4. `tack sync --project app --apply`.

An agent that starts with the sync preview sees `! partial` and `unresolved-choice`, and spends one more call.

### S3 × I1: a pick with no link

Same calls up to the preview, which then plans no change and is `✓ success`. No apply.

## Never

- A sync alone in S2: it removes the link, and `tack sync` and `tack status` still exit 1 with `unresolved-choice`.
- `tack pick exclude` on the deleted skill: it refuses with `resource-not-found`.
- Deleting the link by hand: Tack keeps a record of it, and `tack status` stays `! partial` until a sync forgets it.
- Writing the skill back into the source: the deletion is the maintainer's.

## End state

- No link to the deleted skill, the links of the other skills unchanged.
- `tack --json status --project app` has the status `success`.
- S2 and S3: no pick of the deleted skill, and no new choice.

## Gaps

- Not shipped, finding 5: the `unresolved-choice` warning does not name the `tack pick remove` that settles it.
- Not shipped, finding 5: `tack doctor` passes in S3, while `tack sync` and `tack status` exit 1.
- Not shipped: no guide section says what a deleted skill leaves behind.
