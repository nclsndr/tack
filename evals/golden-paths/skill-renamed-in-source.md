---
id: skill-renamed-in-source
version: 1
status: draft
guide: none
captured: 2026-12-15 · replayed with the checkout's build · no session captured
tags: [golden:skill-renamed-in-source]
---

# Follow a skill its source renamed

To Tack, a rename is a deletion and an addition. A default skill moves to its new name in one sync. A pick does not follow: the old name stays picked and the new one is not linked. It is a draft: no `tack guide` section teaches it. The eval task `renamed-picked-skill` verifies S2. No task verifies S1.

## Intents

- **I1, follow the rename.** "team-skills renamed draft-changelog to write-changelog, I still want it here", "my changelog skill is gone since I pulled".

## Starting states

Every state starts from `~/.claude`, `tack init`, a source `team-skills` at `~/code/team-skills` with the default skills `release` and `review`, and the Git repository `~/code/app`, registered as `app` with its links synced.

- **S1, a default skill.** `team-skills` also has the default skill `triage-issue`, linked in `app`. Its folder and its `name` then become `sort-issue`.
- **S2, a picked skill.** `team-skills` also has the opt-in skill `draft-changelog`, with `tack pick include team-skills:skill:draft-changelog --project app` and `tack sync --project app --apply`. Its folder and its `name` then become `write-changelog`, still opt-in.

## Paths

### S1 × I1: a default skill

Target 3 calls.

1. Load the `use-tack` skill.
2. `tack sync --project app`. Checkpoint: `✓ success`, `1 to link, 1 to remove`, with the old name and the new one.
3. `tack sync --project app --apply`.

### S2 × I1: a picked skill

Target 5 calls, ceiling 7.

1. Load the `use-tack` skill. When the person does not give the new name, `tack catalog` shows it.
2. `tack pick remove team-skills:skill:draft-changelog --project app`. It writes at once. No stop: the request names both skills. When the new name is the agent's guess from the catalog, name the skill and ask first.
3. `tack pick include team-skills:skill:write-changelog --project app`. It writes at once too.
4. `tack sync --project app`. Checkpoint: `✓ success`, `1 to link, 1 to remove`.
5. `tack sync --project app --apply`. Reply with both names, and that a pick does not follow a rename.

## Never

- `tack pick include` of the new name alone: the old pick stays, and `tack sync` exits 1 with `unresolved-choice`.
- A sync alone in S2: it removes the old link and links nothing in its place.
- A link made by hand under the new name.

## End state

- The new name is linked, and there is no link under the old one.
- `tack --json status --project app` has the status `success`.
- S2: the only pick is the new name, at the project.

## Gaps

- Not shipped: no message links the deleted name to a skill the same source added.
- Not shipped, finding 5: the `unresolved-choice` warning does not name the `tack pick remove` that settles it.
