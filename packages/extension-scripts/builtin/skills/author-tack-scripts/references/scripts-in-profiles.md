# Scripts in profiles and bundles

How scripts take part in the profiles and portable bundles the `author-tack-profiles` skill teaches. Every rule of that skill holds here.

## Profiles

A profile file on a script's path overlaps that entry, and both are refused with `declaration-path-overlap` until the file moves. `tack check` on a source or a profile runs no script.

Scripts remain explicit-run resources. `profile adopt --apply` writes no pick, attachment, execution or invented execution allowlist for them, and `profile apply`, for a project or for the user, leaves them run only by `tack script run`.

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
    prerequisites: [Bun runtime, Install the declared package versions explicitly before script run]
```

The artifact carries the script's entrypoint and its explicit package/runtime facts. For an entrypoint with no package dependencies, use `package: none` explicitly instead of claiming missing package facts. Otherwise include `package.json` and lock information, or export reports `profile-bundle-incomplete`, and name the package in the setup prerequisites.

`profile inspect-bundle` and `tack check` on a bundle never run scripts, and no package hook runs automatically. Content portability does not promise offline script execution: the recipient installs the declared packages before `tack script run`.
