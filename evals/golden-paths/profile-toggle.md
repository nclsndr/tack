---
id: profile-toggle
version: 1
status: guide-backed
guide: day-two#turn-a-profile-on-or-off
captured: 2026-12-02 · replayed with the checkout's build · no session captured
tags: [golden:profile-toggle]
---

# Turn a profile on or off

A profile layer is per namespace: `tack profile enable` and `tack profile disable` change one record for one project or the user, at once, and never a pick. The next sync previews the links. Turning a layer off returns to exactly the person's own picks and defaults.

## Intents

- **I1, on for one project.** "Use the team's reviewer profile here", "turn on the dev profile in this repo".
- **I2, off for one project.** "Turn that profile off again", "give me back my own skills in app".
- **I3, on, with one member kept out.** "Use the reviewer profile here, but not triage-issue".

## Starting states

Every state starts from two agent harness homes (`~/.claude`, `~/.codex`), `tack init`, a source `team-skills` at `~/code/team-skills` with the opt-in skills `review` and `release` and the default skill `lint`, the profile `reviewer` with all three as members, and the Git repository `~/code/app`.

- **S1, off, no picks.** `tack source add ~/code/team-skills --apply`, then `tack project add app --apply` from the repository.
- **S2, off, with an exclude and an equal include.** S1, then `tack pick exclude team-skills:skill:lint --project app`, `tack pick include team-skills:skill:review --project app` and `tack sync --project app --apply`.
- **S3, on and linked.** S2, then `tack profile enable team-skills:reviewer --project app` and `tack sync --project app --apply`.
- **S4, fixed.** S1, then `tack profile apply team-skills:reviewer --project app --target-root ~/code/app --force --apply`.

## Paths

### S1 × I1: on for one project

Target 5 calls, ceiling 6.

1. Load the `use-tack` skill.
2. `tack profile`. Checkpoint: `team-skills:reviewer`. Say that the next command writes at once, changes no pick, and that the other command and a sync undo it. No stop: the request names the change, and it undoes fully.
3. `tack profile enable team-skills:reviewer --project app`. Checkpoint: `Enabled profile team-skills/reviewer for project app.`, `+` rows for `review` and `release`, and Next `tack sync --project app`.
4. `tack sync --project app`. Checkpoint: `2 to link` per adapter. Report the members that join. No stop: the request covers the sync.
5. `tack sync --project app --apply`. Reply with the way back: `tack profile disable team-skills:reviewer --project app`, then a sync.

### S2 × I1: on, beside the person's picks

Same 5 calls. The enable lists `lint` as `kept out by your exclude` and `review` as already included, with Next `tack pick remove team-skills:skill:review --project app`. The reply says that the exclude wins, and offers the `pick remove` without running it.

### S3 × I2: off for one project

Target 4 calls.

1. Load the `use-tack` skill.
2. `tack profile disable team-skills:reviewer --project app`. Checkpoint: `release` leaves, `review` stays as included by you, and `Your picks are unchanged`.
3. `tack sync --project app`. Checkpoint: one `remove` per adapter, for `release` only.
4. `tack sync --project app --apply`.

### S1 × I3: on, with one member kept out

S1 × I1, with `tack pick exclude team-skills:skill:lint --project app` before the sync preview. Checkpoint: the preview notes `profile-layer-overridden` for `lint`.

### S4 × I1 or I2: a fixed project

Target 2 calls and a question, no writes.

1. Load the `use-tack` skill.
2. `tack profile enable team-skills:reviewer --project app` refuses with `profile-fixed-context`. Say that the project is fixed, that a fixed application is one-way, and that `tack project remove app` then `tack project add app` ends it and starts from defaults. Ask first.

## Never

- `tack profile apply` to turn a set on for daily work: it erases the project's own selection and has no way back.
- `tack pick include` for each member: the picks stay after the profile changes or goes.
- `tack pick remove` of a redundant include without a yes: after the profile is off, the include is what keeps the member.
- An edit of the profile file to keep one member out for one person: it changes the profile for everyone.

## End state

- S1 and S2 × I1: `tack --json status --project app` reports the layer as `complete`; the choices are unchanged; links for `review` and `release`, and for `lint` only in S1.
- S3 × I2: the state document equals S2's, and so do the links.
- S4: state and links unchanged.

## Gaps

- Shipped: `tack guide day-two` has "Turn a profile on or off", and the enable output lists what each member does and the includes that equal one.
- Not planned: a command that returns a fixed project to the selection it had.
