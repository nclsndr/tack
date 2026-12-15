# Profile for CI

A CI machine runs an agent harness that must get the same few project skills on every run. The
source `ci-tools` declares the profile `ci`, whose file lists them: `triage-ci-failure` and
`fix-lint`. The source also holds `write-changelog`, which the profile leaves out, so the CI project
does not get it. Tack's own skills come with any install, outside the profile.

With this folder copied to `~/ci-tools` on the CI machine, the job runs:

```sh
tack init --adapter claude
tack source add ~/ci-tools --apply
cd ~/app                                   # the repository the job checks out
tack project add ci --apply
tack profile apply ci-tools:ci --project ci --target-root "$PWD" --force --apply
```

`tack profile apply` fixes the project to the profile's list, and `--force` lets a machine that keeps
its state run the job again. `tack profile enable` does not fix the set: it only adds the profile to
what is already on, so `write-changelog` would stay linked. For a machine without the source, carry
the profile in [a bundle](https://tackup.dev/docs/guides/profiles#3-carry-it-to-another-machine).
