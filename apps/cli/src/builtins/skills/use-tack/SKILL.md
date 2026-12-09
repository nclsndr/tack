---
name: use-tack
description: Operate Tack, which delivers skills, agents and hooks to agent harnesses. Use for any `tack` command - discover resources, pick and sync into Claude Code, Codex, Cursor, GitHub Copilot CLI, Gemini CLI, Cline, OpenCode or Pi, check health and upgrades. To create or edit a source, use the `manage-tack-sources` skill.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: default
---

# Use Tack

Tack links skills and agents from registered sources into enabled agent harnesses, and writes hooks into their settings files. Source files stay where they are. Extensions add tools; `tack extension` lists them, and each one that is on brings its own skill.

- First-time setup, or a request to set up Tack: run `tack guide onboarding` and follow it, through the part each part names last.
- A new project, worktree, clone, source or skill after setup, or an adapter or a profile turned on or off: `tack guide day-two`.
- Start of work in a repository that uses Tack: the `prepare-tack-checkout` skill.
- Creating or changing a source: `manage-tack-sources`. Profiles and bundles: `author-tack-profiles`.
- Before you read or follow a linked skill: read `tack-sources`, `tack-user-sources` and `LABEL-guidance`, whichever exist, for source guidance.

Read the reference for the task:

- [setup](references/setup.md): `init`, built-in skills, extensions, sources and projects, upgrade, state.
- [selection](references/selection.md): defaults, picks, profiles on and off, `sync`, adapters and delivery paths.
- [imports](references/imports.md): copy skills from GitHub into a source.
- [maintenance](references/maintenance.md): refresh, cleanup, removals, links in the way, hook warnings, checks, naming a source.
- [output](references/output.md): the JSON envelope and exit codes.
- [explore](references/explore.md): `tack explore`, the operator's terminal editor; under an agent (`terminal-required`) use `tack catalog`, `tack status` and `tack pick`.

## Output

The text view's first line names the command and its status (`✓ success`, `! partial` or `✗` with the failure class), diagnostics carry a code, and `Next` lists the exact commands to run next: follow it before guessing a command. `! partial` exits `1`: the command ran and something needs attention. Text views change in any build: read them, never parse them.

Add `--json` after `tack` only for exact state fields or a structured answer. Only `status`, `sync`, `init`, `doctor`, `upgrade` and `--version` carry a stable payload, and so does a docs command its own skill names; every other command's JSON has no schema ([JSON output](references/output.md#json-output)).

Each command's help marks its mode: `(read)` changes nothing, `(now)` saves at once, `(plan)` previews and `--apply` writes, `(conditional)` may save at once, `(run)` runs a script. Replace uppercase arguments with values from inspection.

## Stay in scope

Do only what was asked: pick or sync nothing beyond the request; preview before any change. Use `--help` only for the command the task needs, and skip inventory sweeps of `catalog`, `source`, `project`, `adapter` and `doctor`, except during onboarding.

## Executable, state and selectors

Find `tack` once per session with `command -v tack`. If there is none, report exactly: "Tack is not installed: no tack on PATH. Install it with npm install --global @tackup/cli." Installing and upgrading Tack is the operator's decision: `tack upgrade` names the command, and `tack init` then relinks the built-in skills.

State defaults to `~/.tack`; `TACK_STATE_DIR` or a root `--state-dir PATH` selects another. Keep one state directory per workflow.

Pass an explicit selector: `--project PROJECT` for a registered project (its name, never a path; `tack project` lists them), `--user` for the user target. Never combine selectors, or pair one with `--cwd`. A request to add a skill "for me", "everywhere" or "globally" means `--user`: user-level links reach every project's agent sessions.

Without a selector, `sync`, `status`, `state clean` and `project refresh` select the project containing the current directory or `--cwd PATH`. Outside a project a bare request fails: do not add `--all` in response; follow its Next (`project refresh --apply` in a new worktree, `project add NAME` in an unregistered repository), pass `--project PROJECT`, or report the failure. `--all` selects every project and the user target; use it only when the operator asks for every project by name or number, such as "every project and my user links".

A source is named by its folder path, its registration ID or its label, and `label:name` names what it holds ([naming a source](references/maintenance.md#naming-a-source)).

An agent harness adapter is machine-wide: `adapter enable` and `adapter disable` change the user target and every project, and nothing (`sync --adapter`, `state clean`, `pick exclude`) limits one to a project. State that scope before you apply, and ask first when the request names one project.

Built-in skills ship with Tack and are always delivered; `pick` refuses them with `builtin-skill-locked`.

## Find and deliver

Read-only, for the fact the task needs: `tack catalog`, `tack doctor`, `tack source`, `tack project`, `tack adapter`, `tack profile`, `tack status`.

To deliver a resource: `tack pick include SOURCE:KIND:NAME --project PROJECT` (or `--user`), as `tack catalog` prints it; it takes several references, all saved or none. Then preview `tack sync --project PROJECT` and apply it with `--apply`. An empty preview often means nothing is picked. Read a `sync` preview's first line and unit headings; state its selector and targets in your reply before you apply. A hook runs a program unasked: name each one under `Hook entries` too.

## Preview, apply and verify

`(plan)` commands, such as `sync`, `source add`, `project add` and `state clean`, preview: inspect the plan, then add `--apply` within the requested task. `source add --apply` and `project add --apply` also sync what they register. `(now)` commands, such as `pick`, `profile enable`, `extension enable` and `tack init`, persist immediately.

Read the reason beside each planned removal before applying. `source-unhealthy`, `quarantined` and the diagnostic `profile-layer-unresolved` mean a broken file, not a choice: fix it with `tack source check SOURCE` or `tack profile check SOURCE:PROFILE`, as its Next names, instead of applying the removal. After applying, run `status` for the same scope and fix what it reports. Leave foreign files and drifted links in place: Tack's ownership evidence decides what it may remove ([links in the way](references/maintenance.md#removal-reasons-and-links-in-the-way)). `tack state reset --apply` answers only an explicit request to remove all Tack-managed links and state.

For authoring, loop: write files, run `tack source check [SOURCE...]` or [their group's check](references/maintenance.md#check-authored-files) until clean.
