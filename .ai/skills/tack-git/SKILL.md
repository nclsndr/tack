---
name: tack-git
description: Use when about to manipulate Git in the Tack project.
---

# Tack Git

Keep Tack branches linear.

- Write commit messages that follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), and name branches `<type>/<name>` with a type CI accepts: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `ci`, `build`, `chore` or `revert`. The name takes lowercase letters, digits, `.`, `_` and `-`.
- Update branches with rebase: `git pull --rebase` for remote changes, `git rebase <base>` to bring a base branch into a feature branch.
- Integrate with a fast-forward merge (`git merge --ff-only <branch>`) or a squash merge. Never create merge commits: when a fast-forward is not possible, rebase first or squash.
- Never run the test suite while Git is replaying commits (`git rebase --exec`, `git bisect run`) or inside a Git hook: Git exports `GIT_DIR` and related variables there, and a test that inherits them runs its fixture Git against the real clone.
