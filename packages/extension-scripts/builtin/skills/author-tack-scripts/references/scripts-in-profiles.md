# Scripts in profiles and bundles

How scripts take part in the profiles and portable bundles the `author-tack-profiles` skill teaches. Every rule of that skill holds here.

## Profiles

A profile file on a script's path overlaps that entry, and both are refused with `declaration-path-overlap` until the file moves. `tack source check` and `tack profile check` run no script.

Scripts run only by `tack script run`: `profile enable` and `profile apply` write no pick, execution or allowlist for them.

## Bundles

A script needs an explicit `bundle-support` entry in its source's `tack.yaml`, with `complete: true`, `files` and non-secret `prerequisites`:

```yaml
version: 1
name: tools
scripts:
  - name: report
    path: tools/report.ts
    description: Produce a report
profiles:
  - name: ci
    path: profiles/ci.yaml
bundle-support:
  - kind: script
    name: report
    complete: true
    files: [tools/helpers.ts, package.json, bun.lock]
    prerequisites: [Bun runtime, Install the packages of package.json (picomatch) before script run]
```

A script with no package dependencies declares `package: none` in its `bundle-support` entry. The `@tackup/cli` import counts as no package: the Tack that runs the script provides it. Otherwise include `package.json` and lock information, and name each package the script imports in the prerequisites, as `picomatch` above, or export reports `profile-bundle-incomplete`.

`bundle inspect` and `bundle check` never run scripts, and no package hook runs. The recipient installs the declared packages before `tack script run`.
