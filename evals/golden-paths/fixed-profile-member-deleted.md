---
id: fixed-profile-member-deleted
version: 1
status: draft
guide: none
captured: 2026-12-15 · replayed with the checkout's build · no session captured
tags: [golden:fixed-profile-member-deleted]
---

# Repair a fixed profile that lost a member

`tack profile apply` fixes a project to the exact members the profile had that day. When one of them leaves its source, no sync changes the project: the link to the deleted skill stays, and the healthy members get no update either. Applying the profile again settles it. It is a draft: the `author-tack-profiles` skill teaches the apply, and no `tack guide` section teaches this repair. The eval task `deleted-profile-member` verifies S1. No task verifies S2.

## Intents

- **I1, repair.** "The CI project has a broken skill link and sync does not fix it", "triage-issue left the ci profile, update this project".

## Starting states

Every state starts from `~/.claude`, `tack init`, a source `team-skills` at `~/code/team-skills` with the skills `release`, `review` and `triage-issue` and the profile `ci` with all three as members, and the Git repository `~/code/app`, registered as `app`. Then `tack profile apply team-skills:ci --project app --target-root ~/code/app --force --apply`.

- **S1, the profile dropped it too.** The folder of `triage-issue` is deleted and the profile no longer names it.
- **S2, the profile still names it.** Only the folder is deleted.

## Paths

### S1 × I1: apply the profile again

Target 3 calls, ceiling 6.

1. Load the `author-tack-profiles` skill.
2. `tack profile apply team-skills:ci --project app --target-root ~/code/app --force`. Checkpoint: `✓ success`, `Direct members (2)`, and `remove  .claude/skills/triage-issue` with the reason `source-missing`. Say that `--force` replaces the fixed application with the profile as it is now, and name every member that joins or leaves. No stop: the project stays on the profile the person named.
3. The same command with `--apply`. Reply with the member that left.

An agent that starts with `tack sync --project app` sees `! partial` and `profile-inventory-unresolved`.

### S2 × I1: the profile needs its maintainer first

Target 3 calls and a question, no writes.

1. Load the `author-tack-profiles` skill.
2. The same preview refuses with `profile-member-missing`.
3. `tack profile check team-skills:ci` names the line. Say that the profile still lists a skill its source no longer has, and that editing the file changes the profile for everyone who uses it. Ask whether to take the member out. After a yes, continue as S1.

## Never

- `tack sync --project app --apply` as the fix: it plans nothing and the broken link stays.
- `tack project remove app` then `tack project add app`: it ends the fixed profile and links the defaults.
- Deleting the link by hand: the fixed application still names the member, and `tack status` stays `! partial`.

## End state

- S1: no link to `triage-issue`, the other members linked, and `tack --json profile` lists `ci` as applied to `app`.
- S1: `tack --json status --project app` has the status `success`.
- S2: state, links and the profile file unchanged.

## Gaps

- Not shipped, finding 3: with an unresolved member, the sync preview says "Everything is up to date" beside its warning, and names neither the broken link nor the `tack profile apply` to run.
- Not shipped: no guide section says that a fixed profile needs a new apply after its source changes.
