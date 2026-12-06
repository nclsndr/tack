#!/usr/bin/env bash
# Builds the throwaway machine the website recordings run against, on a real disk, under one lab
# folder. It mirrors the features page's own example (apps/website/components/features-page/content.ts):
# the source ~/agent-setup (skills review, commit and the opt-in pdf, the command ship), the Git
# project ~/code/app, and the home folders of Claude Code and Codex, the agents the page's real
# sync preview was made with.
#
#   $LAB/home/you                  HOME of the recording
#   $LAB/home/you/.tack            TACK_STATE_DIR, so nothing touches the real ~/.tack
#   ~/.remotes/agent-setup.git     the team remote of ~/agent-setup, with a teammate's `release`
#                                  skill waiting; the clone names it by a relative path, so
#                                  `git pull` prints no lab path
#
# Usage: setup-world.sh <lab folder> <scenario>   (the folder is wiped first; needs `tack` on PATH)
#   explore   tack init, ~/agent-setup registered, project app added and linked; the teammate's
#             `release` skill waits upstream for `git pull`
#   preview   the same, and the `release` skill already pulled, not yet linked
set -euo pipefail

lab=${1:?pass the lab folder}
scenario=${2:?pass the scenario: explore or preview}
home="$lab/home/you"
rm -rf "$lab"
mkdir -p "$home/.remotes"
upstream="$home/.remotes/agent-setup.git"

# Fixed identity and dates, so commit IDs are the same on every run.
export GIT_AUTHOR_NAME="Ada" GIT_AUTHOR_EMAIL="ada@example.com"
export GIT_COMMITTER_NAME="Ada" GIT_COMMITTER_EMAIL="ada@example.com"
export GIT_AUTHOR_DATE="2026-01-05T09:00:00Z" GIT_COMMITTER_DATE="2026-01-05T09:00:00Z"
export GIT_CONFIG_GLOBAL="$home/.gitconfig" GIT_CONFIG_NOSYSTEM=1
export HOME="$home" TACK_STATE_DIR="$home/.tack"

cat > "$home/.gitconfig" <<GIT
[user]
	name = Ada
	email = ada@example.com
[init]
	defaultBranch = main
[pull]
	ff = only
[advice]
	detachedHead = false
GIT

skill() { # path name description body
  mkdir -p "$(dirname "$1")"
  printf -- '---\nname: %s\ndescription: "%s"\n---\n\n%s\n' "$2" "$3" "$4" > "$1"
}

# The source, built in a seed repository and pushed to the team remote, then cloned to
# ~/agent-setup. Its tack.yaml is the page's sourceFigure.
seed="$lab/seed"
git init -q --bare "$upstream"
git init -q "$seed"
mkdir -p "$seed/commands"
cat > "$seed/tack.yaml" <<YAML
version: 1
name: agent-setup
description: Review and release skills.
maintainers: [platform-team]
guidance:
  - when: Before you edit any skill of this source.
    body: Branch first, never commit on main.
skills: [{ path: skills }]
commands: [{ path: commands }]
YAML
skill "$seed/skills/review/SKILL.md" review \
  "Review a change for correctness, naming and tests before it is pushed." \
  $'# Review\n\nRead the diff top to bottom, then check each test names a behaviour.'
skill "$seed/skills/commit/SKILL.md" commit \
  "Write a conventional commit message from the staged diff." \
  $'# Commit\n\nSummarise the why in the subject; keep the body to what changed.'
# pdf is opt-in: a project picks it, so `tack explore` has something to pick.
mkdir -p "$seed/skills/pdf"
cat > "$seed/skills/pdf/SKILL.md" <<'MD'
---
name: pdf
description: "Fill, split and read PDF files."
metadata:
  tack: |
    version: 1
    activation: opt-in
---

# PDF

Use the form fields before drawing text.
MD
printf -- "---\ndescription: Cut a release from main\n---\n\nBump the version, tag main and write the changelog.\n" > "$seed/commands/ship.md"
git -C "$seed" add -A && git -C "$seed" commit -q -m "Add review, commit and pdf skills"
git -C "$seed" remote add origin "$upstream" && git -C "$seed" push -q origin main
git clone -q "$upstream" "$home/agent-setup"
git -C "$home/agent-setup" remote set-url origin ../.remotes/agent-setup.git

# A teammate's push, waiting upstream.
export GIT_AUTHOR_NAME="Lin" GIT_AUTHOR_EMAIL="lin@example.com" GIT_COMMITTER_NAME="Lin" GIT_COMMITTER_EMAIL="lin@example.com"
export GIT_AUTHOR_DATE="2026-01-06T10:00:00Z" GIT_COMMITTER_DATE="2026-01-06T10:00:00Z"
skill "$seed/skills/release/SKILL.md" release \
  "Cut a release: bump the version, tag main and write the changelog." \
  $'# Release\n\nFollow the handbook\'s releases page step by step.'
git -C "$seed" add -A && git -C "$seed" commit -q -m "Add release skill" && git -C "$seed" push -q origin main
rm -rf "$seed"
export GIT_AUTHOR_NAME="Ada" GIT_AUTHOR_EMAIL="ada@example.com" GIT_COMMITTER_NAME="Ada" GIT_COMMITTER_EMAIL="ada@example.com"

# The Git project app.
dir="$home/code/app"
mkdir -p "$dir"
git init -q "$dir"
printf '# app\n\nThe web app.\n' > "$dir/README.md"
printf 'node_modules/\n.env\n' > "$dir/.gitignore"
git -C "$dir" add -A && git -C "$dir" commit -q -m "Initial commit"

# Two agents' home folders, as the page's real preview had: Claude Code and Codex.
mkdir -p "$home/.claude" "$home/.codex"

# The machine as it is after Get started: Tack set up, the source registered, app linked.
(cd "$home" && tack init >/dev/null)
tack source add "$home/agent-setup" --apply >/dev/null
(cd "$dir" && tack project add app --apply >/dev/null)

case $scenario in
  explore) ;;
  preview) git -C "$home/agent-setup" pull -q ;;
  *) echo "unknown scenario: $scenario" >&2; exit 1 ;;
esac

echo "world ready ($scenario): $home"
