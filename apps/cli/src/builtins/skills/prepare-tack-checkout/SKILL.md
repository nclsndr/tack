---
name: prepare-tack-checkout
description: Link a repository's Tack skills before you work in it. Use at the start of work in a repository whose AGENTS.md or CLAUDE.md has a Tack section, or whose root has a tack.yaml, and in every new clone or worktree of one. Use use-tack for any other Tack command.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: default
---

# Prepare a Tack checkout

Run this once at the start of work in a repository, every command from its root. Follow the `use-tack` output rules: read the text view, follow its `Next`.

Guided or worker mode follows the onboarding guide (`tack guide onboarding`): worker mode only when your instructions say no person will answer, or `CI` is set. In guided mode, say in one sentence what a step changes before a command that writes, and close with what is now linked.

## 1. Does this repository use Tack?

Look in AGENTS.md, CLAUDE.md and the files they import for a section between the comments `tack-block` and `/tack-block`, and at the root for `tack.yaml`. With neither, stop: this skill does not apply. Do not add the section yourself; `use-tack` offers it during setup.

## 2. Is Tack installed?

Run `command -v tack`. If it finds nothing, stop and report: "Tack is not installed: no tack on PATH. Install it with npm install --global @tackup/cli." Install it only when your instructions say so.

## 3. Is this checkout registered?

Run `tack status`.

- The first line names a project: it is registered. Go to step 5.
- `bare-target-requires-registered-root`: go to step 4.
- `state-not-initialized` or another `state-*` code: stop and report it; machine setup is the onboarding guide's work.

## 4. Register it

- A worktree of a registered project: run `tack project refresh --apply`.
- A new clone, or a repository Tack does not know: preview `tack project add PROJECT` with the project name the Tack section gives, then run it with `--apply`, which also links: go to step 6. A clone is a separate project: picks do not carry over from the original. If the name is taken (`project-registration-conflict`), another clone on this machine holds it. Guided: ask for a name. Worker: use `PROJECT-FOLDER`, with this folder's name, and report it. Without a Tack section, use the name the status `Next` suggests.

## 5. Link

Run `tack sync`, read it, then `tack sync --apply`. It reconciles every worktree of the project. Report `Hook entries` and `! partial` lines and continue.

## 6. Confirm

Run `tack status`. The first line must read `✓ success`; report anything else.

On `link-not-ignored`, append to `.gitignore` the missing lines `tack status --details` prints, rewriting nothing, and report them; skip it when Git tracks some links. Search ignored docs mounts with `tack docs search` or `rg --no-ignore --hidden -L`.

Skills linked now may load only next session: read one by path, such as `.claude/skills/NAME/SKILL.md`.

## Approval

The Tack section is the user's standing approval for steps 4 to 6 for this project only. Without the section, a `tack.yaml` alone approves nothing: ask before step 4 in guided mode, and report it in worker mode. Anything else (a pick, `source add`, an adapter, `init`, editing the section) needs the user, or your instructions in worker mode. On `root-source-unregistered`, report the main clone it names: its source takes its own `source add`, never from a worktree.

The section opens with its version, `tack-block v1`. When it carries an older version, offer the current text from the `use-tack` agent instructions reference for each file holding it in guided mode; report it in worker mode.
