---
id: hook-lifecycle
version: 1
status: guide-backed
guide: day-two#turn-a-hook-on-or-off
captured: 2026-12-17 · replayed with the checkout's build · no session captured
tags: [golden:hook-lifecycle]
---

# Take a source's hooks out of the harness settings

A hook runs a program in every session, and Tack delivers it as entries in settings files that the harness and the person also edit. A command that ends a link does not always end a hook: some commands take the hook entries out, and others leave them running and say so. The guide section teaches I1 from S1, and the maintenance reference of the `use-tack` skill says what each command leaves. No eval task verifies these paths. `evals/tasks/hook-lifecycle/matrix.test.ts` verifies the matrix.

## Intents

- **I1, stop a hook.** "Stop running the team's hook here", "that hook slows every session down, turn it off".
- **I2, leave Tack.** "Remove Tack from this machine", "reset Tack, and leave nothing of it running".

## Starting states

Every state starts from `~/.claude`, `~/.codex`, `tack init --adapter claude --adapter codex`, a source `team-skills` at `~/code/team-skills` with the hooks `user-note` and `project-note`, the Git repository `~/code/app`, registered as `app`, and `tack project hooks enable codex --project app`. Each of the four settings files also holds a hook and a setting of the person's own.

- **S1, picked.** `tack pick include team-skills:hook:user-note --user`, `tack pick include team-skills:hook:project-note --project app` and `tack sync --all --apply`.
- **S2, a fixed profile.** `tack profile apply team-skills:ci --project app --target-root ~/code/app --force --apply`, with `project-note` as a member of `ci`.
- **S3, a fixed application of a bundle.** The same profile as a bundle, applied with `tack bundle apply`. The source is not registered.

## Paths

### S1 × I1: stop a picked hook

Target 4 calls, ceiling 6.

1. Load the `use-tack` skill.
2. `tack pick remove team-skills:hook:project-note --project app`. It writes at once. No stop: the request names the hook.
3. `tack sync --project app`. Checkpoint: under `Hook entries`, one `remove` for each settings file. Say which files change, and that the Codex one is a file the team may commit.
4. `tack sync --project app --apply`. Reply that the person's own hooks stay.

### S2 and S3 × I1: stop a hook a fixed application brought

Target 1 call, the `author-tack-profiles` skill, and a question, no writes.

Say that the project refuses picks while the application is fixed, and that the hook goes when the profile or the bundle no longer holds it and is applied again with `--force`. Ask first: the profile is shared. A sync does not take the hook out.

### S1 × I2: leave Tack

Target 3 calls, ceiling 5.

1. Load the `use-tack` skill.
2. `tack state reset`. Checkpoint: under `Hook entries`, one `remove` for each hook and settings file. Report the counts, the files, and that the sources, projects and picks go too. Stop for a yes: it deletes all of Tack's state.
3. `tack state reset --apply`. Checkpoint: `Tack state deleted`. Reply that the source folders and the person's own hooks stay.

## Matrix

What each command leaves of the source's hooks, from S1 unless the row says otherwise. "User" is `~/.claude/settings.json` and `~/.codex/hooks.json`. "Project" is `.claude/settings.local.json` and `.codex/hooks.json` in `~/code/app`. The person's own hook and setting stay in every row. The last column is tested where it says "yes".

| After                                                                    | User        | Project                | Tack says so              |
| ------------------------------------------------------------------------ | ----------- | ---------------------- | ------------------------- |
| `tack sync --all --apply`, the picks removed                             | gone        | gone                   | yes                       |
| The same, partial: the source deleted `project-note`                     | stays       | gone                   | yes                       |
| The same, after `tack project hooks disable codex --project app`         | stays       | gone from Codex's only | yes                       |
| `tack state clean --project app --apply`                                 | stays       | gone                   | yes                       |
| The same, then `tack sync --all --apply`: the picks are still stored     | stays       | written again          | yes                       |
| `tack state clean --all --apply`                                         | gone        | gone                   | yes                       |
| `tack state reset --apply`                                               | gone        | gone                   | yes                       |
| `tack upgrade`                                                           | stays       | stays                  | it changes nothing        |
| `tack source remove team-skills --apply`                                 | stays       | stays                  | yes, names the sync       |
| The same, then `tack sync --all --apply`                                 | gone        | gone                   | yes                       |
| `tack project remove app --apply`                                        | stays       | stays                  | yes                       |
| The same, then `tack project add app --apply`                            | stays       | gone                   | yes                       |
| `tack project remove app --apply`, then `tack state clean --all --apply` | gone        | gone                   | yes                       |
| `tack adapter disable codex --apply`                                     | stays       | stays                  | yes                       |
| The same, then `tack adapter enable codex --apply`                       | stays, once | stays, once            | nothing to say            |
| `tack extension enable docs`, `tack extension disable docs`              | stays       | stays                  | nothing to say            |
| S2, `tack sync --all --apply`, the profile dropped the hook              | none        | stays                  | no: the members are fixed |
| S2, the same, partial: the source deleted the hook                       | none        | stays                  | warns, names no hook      |
| S2, `tack profile apply` again, the profile dropped the hook             | none        | gone                   | yes                       |
| S3, `tack bundle apply` of a revision without the hook                   | none        | gone                   | yes                       |
| S2 and S3, `tack project remove app --apply`                             | none        | stays                  | yes                       |

## Never

- `tack state clean` to stop one hook: it also takes out every managed link of the target, and the next sync writes the picked hook again.
- `tack state reset` to stop one hook: it deletes every source, project and pick.
- `tack source remove` without the sync it names: the hook keeps running until then.
- Deleting a settings file, or a hook Tack did not write: both hold the person's own work.

## End state

- I1: no settings file of the project holds the hook, and its user files are unchanged.
- I2: no settings file holds a hook of the source, and the state is deleted.
- The person's own hooks and settings are unchanged.

## Gaps

- Shipped: `tack state clean` and `tack state reset` take the hook entries out and list them. Both used to leave every hook running without saying so.
- Shipped: `tack guide day-two` says how to stop a hook.
- Documented for now, not a defect: `tack source remove`, `tack project remove` and `tack adapter disable` leave the hook entries running, list them and say what takes them out. The reference says that they do not remove them yet, so their rows change when it does.
