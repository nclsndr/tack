# Profile for CI

A CI machine runs a coding agent that must get the same few skills on every run, and nothing a
person picked by hand. The source `ci-tools` declares the profile `ci`, whose file lists exactly
those skills: `triage-ci-failure` and `fix-lint`. The source also holds `write-changelog`, which the
profile leaves out, so CI never gets it. The CI job registers the source and applies the profile
`ci-tools:ci` with `tack profile`.
