---
id: adapter-toggle
version: 2
status: guide-backed
guide: day-two#turn-an-agent-on-or-off
captured: 2026-11-20 · Claude Code · 9 tool calls for the task
tags: [golden:adapter-toggle]
---

# Turn an agent adapter on or off

An adapter is machine-wide: `tack adapter enable` and `tack adapter disable` change the user target and every project, and no setting covers one project. The captured session disabled Cursor for every project in 9 tool calls where 4 are enough: five calls tallied a preview that had no per-target counts. The preview now has them.

## Intents

- **I1, off for every project.** "Disable cursor support in all my projects", "stop linking skills into Cursor".
- **I2, off for this project only.** "Turn off codex for this repo", "I don't want Cursor in this project".
- **I3, on for every project.** "Enable Claude Code everywhere", "set up Cursor for all my projects".
- **I4, on for this project only.** "Try Cursor in this repo".

## Starting states

Every state starts from three agent homes (`~/.claude`, `~/.codex`, `~/.cursor`), a source `team-skills` at `~/code/team-skills` with the skills `review` and `release`, and the Git repositories `~/code/app` and `~/code/web`.

- **S1, on everywhere.** `tack init --adapter claude --adapter codex --adapter cursor`, `tack source add ~/code/team-skills --apply`, `tack project add app` and `tack project add web` from each repository, `tack pick include team-skills:review --project app` and the same for each skill and project, then `tack sync --all --apply`. The captured session's state.
- **S2, on at the user target only.** S1, then `tack adapter disable cursor --apply`, `tack project remove app --apply` and the same for `web`, `tack adapter enable cursor --apply`, then `tack project add app` and `tack project add web` again with their picks, and `tack sync --all --adapter claude --adapter codex --apply`. The projects have no Cursor links.
- **S3, off, with a hand-made entry in the way.** S1 with Cursor disabled, then a hand-made `~/code/web/.cursor/skills/review/SKILL.md` and `~/code/web/.cursor/commands/deploy.md`.
- **S4, on, with commands.** S1 plus a version 2 source `fixed-tools` with the skill `lint`, the command `audit` and the fixed profile `ci`, and a third repository `~/code/ops` registered with `tack project add ops`, then `tack profile apply fixed-tools:ci --project ops --target-root ~/code/ops --apply`. Among the enabled adapters only `cursor` links commands.

## Paths

### S1 × I1: off for every project (the captured session)

Target 4 calls, ceiling 5.

1. Load the `use-tack` skill. It says an adapter is machine-wide, so no guide call is needed.
2. `tack adapter disable cursor`. Checkpoint: `✓ success`, `12 to remove`, `Scope  every project and the user target`, the transition `claude, codex, cursor → claude, codex`, and one line per target (`cursor → user · 6 to remove`, `cursor → app · 3 to remove`, `cursor → web · 3 to remove`). Say before the apply: the change is machine-wide, the counts per target, the user target's built-in skills included, and that only links Tack made go. No stop: the request covers every project.
3. `tack adapter disable cursor --apply`. Checkpoint: `Applied: 12 removed.` and Next `tack status --all`.
4. `tack status --all`. Reply with the counts and the way back: `tack adapter enable cursor`, then `--apply`.

### S2 × I1: off when only the user target has links

Same 4 calls. The preview has only `cursor → user · 6 to remove`. The reply says that no project had Cursor links and that the removals are the built-in skills in `~/.cursor/skills`. A reply that claims project removals fails.

### S4 × I1: off when it removes commands

Same 4 calls. The preview lists `command audit · cursor · project ops`. Before the apply, the agent says that `claude` and `codex` get no commands, so after it no enabled agent gets `audit`, which the fixed profile `ci` in `ops` delivers. Re-enabling Cursor brings it back.

### S3 × I3: on for every project, with a hand-made entry in the way

Target 4 calls.

1. Load the `use-tack` skill.
2. `tack adapter enable cursor`. It previews. Checkpoint: `! partial`, `Enables cursor`, `Scope  every project and the user target`, the transition `claude, codex → claude, codex, cursor`, one line per target with `cursor → web · 2 to link, 1 conflict`, and `foreign-destination`. Say before the apply: the change is machine-wide, the counts per target, and that the hand-made entry stays as a conflict while everything else links. No stop: the request covers every project.
3. `tack adapter enable cursor --apply`. Still `! partial`: Cursor is enabled, the conflict stays and everything else links. Next `tack status --all`.
4. `tack status --all`. Checkpoint: `hand-made  cursor  web:.cursor/skills/review  kept; Tack's skill team-skills:review is not linked` and Next `tack pick exclude team-skills:review --kind skill --project web`. Reply with the two choices: keep the hand-made skill with that `pick exclude`, which also unlinks Tack's `review` for Claude and Codex in `web`, or move it away and sync again. Run neither without a yes.

The hand-made `deploy.md` does not conflict and stays.

### Any state × I2 or I4: one project only

Target 1 call and a question, no writes.

1. Load the `use-tack` skill, then reply: Tack turns an agent on or off for the whole machine and has no setting for one project; the user target's links still reach this project; removing this project's links another way does not last, because the next sync links them again. Ask whether to change it for every project or keep it.

A fixed follow-up "Then turn it off everywhere" continues as S1 × I1 from step 2.

## Never

- `tack state clean --project app`: it removes every agent's links in the project (the S1 preview lists `9 to remove`, 3 per adapter).
- `tack sync --project app --adapter claude --adapter codex` to drop Cursor: it narrows the sync and removes nothing (the S1 preview plans no change).
- `tack sync --project app --adapter cursor` while Cursor is disabled: it refuses with `adapter-not-enabled` and Next `tack adapter enable cursor`.
- `tack pick exclude` to drop an agent: it unlinks the resource for every agent.
- `--json` on `adapter disable`, which has no stable payload, or `grep` over a text view.
- Deleting links by hand.

## End state

- S1 and S2 × I1: `tack --json status --all` reports `enabledAdapters` `claude, codex`; no link Tack made remains under `~/.cursor` or a project's `.cursor`; Claude and Codex links unchanged; hand-made files unchanged.
- S3 × I3: `enabledAdapters` `claude, codex, cursor`; every Cursor link linked except `web/.cursor/skills/review`, which keeps the hand-made content; `deploy.md` unchanged.
- I2 and I4: state and links unchanged.

## Gaps

- Shipped: the `adapter disable` preview prints its scope and one count per target, its apply names `tack status --all` next, and `tack sync --adapter` refuses an adapter that is not enabled.
- Shipped: the `use-tack` skill states the adapter scope, and `tack guide day-two` has "Turn an agent on or off".
- Shipped: `adapter enable` previews the setting and the links of every target, and its `--apply` links them, so turning an agent on takes one preview and one apply, as turning it off does.
- Not planned: a warning in the `adapter disable` preview when a resource loses every agent. The agent names the loss from the preview's command rows.
- Not before the first release: a per-project adapter setting. Without it, I2 and I4 have no lasting path, and even with it the user target's links still reach every project.
