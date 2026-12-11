---
name: commit-message
description: Write a conventional commit message for the staged change. Use before every commit.
metadata:
  tack: |
    version: 1
    user-activation: default
---

# Commit message

1. Read the staged diff with `git diff --staged`.
2. Pick the type: `feat`, `fix`, `refactor`, `docs`, `test` or `chore`.
3. Write one subject line under 72 characters, in the imperative mood.
