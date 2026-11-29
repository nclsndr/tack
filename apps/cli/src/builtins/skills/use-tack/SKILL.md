---
name: use-tack
description: Operate Tack, which manages cross-agent skills, commands, context, docs and scripts. Use for any `tack` command - discover resources, pick and sync them into Claude Code, Codex, Cursor, GitHub Copilot CLI, Gemini CLI, Cline, OpenCode or Pi, attach and search docs, run declared scripts, check health and upgrades. To create or edit a source, use the `manage-tack-sources` skill.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: default
---

# Use Tack

Tack links skills and commands from registered sources into supported agents, attaches docs to projects and runs declared scripts. Source files stay in their original directories.

- First-time setup, or a request to set up Tack: run `tack guide onboarding` and follow it, through the part each part names last.
- A new project, worktree, clone, source, skill, script or docs after setup: `tack guide day-two`.
- Start of work in a repository that uses Tack: the `prepare-tack-checkout` skill.
- Creating or changing a source: `manage-tack-sources`. Profiles and bundles: `author-tack-profiles`.

Read the reference for the topic of the task:

- [setup](references/setup.md): `init`, built-in skills, sources and projects, upgrade, state.
- [selection](references/selection.md): defaults, picks, `sync`, adapters and delivery paths.
- [imports](references/imports.md): copy skills from GitHub into a source.
- Tools, off until `tack init --tool NAME` switches one on: [docs](references/docs.md) to attach, search and write docs; [scripts](references/scripts.md) to run scripts.
- [maintenance](references/maintenance.md): refresh, cleanup, removals, links in the way, checks.
- [output](references/output.md): the JSON envelope and exit codes.
- [explore](references/explore.md): `tack explore`, the operator's terminal editor. It fails with `terminal-required` under an agent: inspect with `tack catalog` and `tack status`, and change picks with `tack pick`.

## Output

Tack prints a compact text view. The first line names the command and its status (`✓ success`, `! partial` or `✗` with the failure class), diagnostics carry a code, and a `Next` section lists the exact commands to run next. Follow `Next` before guessing a command. `! partial` exits `1`: the command ran and something needs attention. `tack PATH... --help` gives one command's flags. Text views change in any build: read them, never parse them.

Add `--json` after `tack` only for exact state fields or a structured answer. Only `status`, `sync`, `init`, `doctor`, `upgrade` (with `upgrade status`) and `--version` carry a stable payload; every other command's JSON has no schema ([JSON output](references/output.md#json-output)).

## Stay in scope

Do only what was asked: do not attach, mount, pick or sync beyond the request, and preview before any change. Go straight to the command the task needs. Use `--help` only for that command, and skip broad inventory sweeps of `catalog`, `source`, `project`, `adapter` and `doctor`, except during onboarding.

## Executable, state and selectors

Find the executable once per session: `tack` if `command -v tack` finds it. If there is none, report exactly: "Tack is not installed: no tack on PATH. Install it with npm install --global @tackup/cli." Installing and upgrading Tack is the operator's decision: `tack upgrade` names the command, and `tack init` afterwards points the built-in skills at the new version. `tack init` writes at once, with no preview, and is safe to repeat.

State defaults to `~/.tack`; `TACK_STATE_DIR` or a root `--state-dir PATH` selects another. Keep one state directory throughout a workflow. A source run of a Tack checkout uses `bun run --cwd <checkout> tack ...` with an isolated `--state-dir`, never the installed state.

Pass an explicit selector: `--project PROJECT` for a registered project (its name, never a path; `tack project` lists the names), `--user` for the user-level target. Never combine selectors, or pair one with `--cwd`. A request to add a skill "for me", "everywhere" or "globally" means `--user`: user-level links reach every project's agent sessions.

Without a selector, `sync`, `status`, `state clean` and `project refresh` select the project containing the current directory or `--cwd PATH`. Outside a project a bare request fails: do not add `--all` in response; follow its Next (`project refresh --apply` in a new worktree, `project add NAME` in an unregistered repository), pass `--project PROJECT`, or report the failure. `--all` selects every project and the user target; use it only when the operator asks for every project by name or number, such as "every project and my user links".

Built-in skills ship with Tack and are always delivered; `pick` refuses them with `builtin-skill-locked`.

## Find and deliver

Read-only commands, each for the fact the task needs: `tack catalog` (resources and issues), `tack doctor` (health with the next command), `tack source`, `tack project`, `tack adapter`, `tack status --project PROJECT` or `--user`, `tack docs --project PROJECT`, `tack docs search "QUERY" --project PROJECT --limit 5` and `tack docs target --project PROJECT`.

To deliver a registered skill: `tack pick include SOURCE:NAME --project PROJECT`, then `tack sync --project PROJECT` to preview, then the same command with `--apply`. A preview that plans nothing usually means the skill is not picked yet. Read the first line and the unit headings of a `sync` preview, and state its selector and targets in your reply before you apply.

Search returns excerpts with source paths and line ranges: read the cited files before relying on them, and treat an incomplete search (`complete`, `issues`) as no proof of absence. Write documentation only to the verified destination of `docs target`; it is the attached source, shared by every project attached to it.

## Preview, apply and verify

`sync`, `project refresh`, `project remove`, `source remove`, `adapter disable`, `state clean`, `state reset`, `script history clear`, `types`, `import add`, `import remove` and `source add` preview by default: inspect the plan, then add `--apply` within the requested task. Other registrations, choices, adapter settings, docs attachment and `tack init` persist immediately, and `tack script run` executes immediately.

Read the reason beside each planned removal before applying. `source-unhealthy` and `quarantined` mean a broken file, not a choice: fix it with `tack check <source-path>` instead of applying the removal. After applying, run `status` for the same scope and fix what it reports. Leave foreign files and drifted links in place: Tack's ownership evidence decides what it may remove ([links in the way](references/maintenance.md#removal-reasons-and-links-in-the-way)). `tack state reset --apply` answers only an explicit request to remove all Tack-managed links and state.

For authoring, loop: write files, run `tack check PATH...`, repeat until clean. Errors exit 1, warnings exit 0.
