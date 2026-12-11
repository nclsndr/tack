---
name: fix-lint
description: Fix the lint and format errors a CI job reports. Use when the lint job fails.
---

# Fix lint

1. Run the project's formatter, then its linter.
2. Fix each remaining error by hand; never disable a rule.
3. Run both again until they pass.
