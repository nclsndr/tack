---
name: author-tack-profiles
description: Author, declare, inspect and repair Tack profiles. Use for profile files, source linkage, turning a profile on or off, membership copies, explicit fixed application and portable content bundles. Use manage-tack-sources for resource declarations and use-tack for daily selection.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: default
---

# Author Tack profiles

A profile is a positive list of existing resources a source declares; it is not a resource kind. Use `manage-tack-sources` before changing the owning source, including its maintainers check. Each extension's skill says how a profile carries its resources.

## Write and check a profile

1. Inspect the resources with `tack catalog --details`. The terminal explorer is for people ([edit a profile in it](references/apply.md#edit-a-profile-in-the-terminal-explorer)).
2. Declare the file in the owning source's `tack.yaml`, under `profiles`:

```yaml
version: 1
name: tools
skills:
  - path: skills
profiles:
  - name: ci
    path: profiles/ci.yaml
```

3. Write the separately versioned file. Only `version`, `name` and `members` are accepted, and its `name` must match the declaration. The path is a source-relative regular file. A profile file inside a declared resource folder, or on a declared file, overlaps that entry: both are refused with `declaration-path-overlap` until the folder entry excludes the file or the file moves.

```yaml
# profiles/ci.yaml
version: 1
name: ci
members:
  - tools:skill:review
  - team:agent:audit
```

Each member is `source:kind:name`, as `tack catalog` prints it; copy it from there. The source part is a label: the profile's own label names its own source, and any other label names that source. While two sources share a label, neither has it (`source-label-clash`), so its members do not resolve until one `name` changes. A member of another form fails with `profile-member-reference-invalid`, which names the references it most likely meant. After a rename of the source's own `name`, each line that still names the old label fails with `profile-member-source-renamed` and its replacement. Missing members never retarget. Registration IDs and commit pins never belong in a profile. Required dependencies follow each resource's metadata. A built-in skill as a member warns `profile-builtin-omitted` and is skipped.

Everything a profile brings, members and their required dependencies, must hold one resource per kind and name: two, such as `team:skill:review` and `personal:skill:review`, fail with `profile-inventory-collision`, since no agent harness folder holds both. Keep one. A required dependency that shares its name with a default-selected resource of another source the check sees warns `profile-dependency-twin`: where that twin is selected, sync links neither. List the dependency as a member, which wins over a default twin.

4. Run `tack profile check SOURCE:PROFILE` until clean. By `SOURCE:PROFILE` it reads the registrations, read-only, so companion sources resolve as they do for apply. Before registration, check by path with each companion source's folder: `tack profile check /absolute/path/to/source /absolute/path/to/companion-source`. `tack source check` checks the whole source, profiles included. Errors exit 1, warnings exit 0; no authored code runs.

## Use a profile day to day

`tack profile enable SOURCE:PROFILE --project PROJECT` (or `--user`) turns a profile on at once as a live layer and `tack profile disable` turns it off. Picks never change and win over members; `tack sync` previews the links. The `use-tack` skill owns the selection rules.

`tack profile save SOURCE NAME --project PROJECT` previews copying the effective user and project selection into a profile, with origins and file and declaration changes; `--apply` saves only the profile. `--input user` or `--input project` narrows the input, and `--edit` updates an existing profile. Read [copy workflows](references/copy-workflows.md) for CI, VPS and team walkthroughs.

## Carry hooks

A hook runs a program on every matching agent event, so it is opt-in: a profile is how a configuration carries one. List it as a member, such as `team:hook:review-batches`. Before anything is written, show the operator what each harness gets: `tack sync --project PROJECT` after `profile enable` lists each settings file under `Hook entries`, and `tack profile apply` without `--apply` names the file beside the member. Both list each harness that skips the hook, and neither shows what it runs: read the hook's file in the source, and each script it names with `${TACK_HOOK_DIR}`, the folder of that file, then name its events and commands. Apply only once they agree.

Claude Code gets every hook. Codex gets one it can run whole, and in a project only while `tack project hooks` shows them on, the root is not the home folder and the hook does not use `${TACK_HOOK_DIR}`; no other harness gets any. The `use-tack` skill owns that switch, Codex's trust step and the `settings-entry-*` warnings. `tack profile disable` and a sync take the hooks out again; ending a fixed target with `project remove` or `source remove` does not.

## Apply a fixed profile

`tack profile apply SOURCE:PROFILE --project PROJECT --target-root /absolute/project` (one `--target-root` per registered root) or `--user --target-home /isolated/home` previews a fixed, exact inventory at one complete target; `--apply` writes. Required external sources must already be registered. Existing picks, exclusions, enabled profiles, docs settings or an earlier application need `--force`, which replaces them for good: apply is one-way. Force never bypasses isolation or foreign-content protection. The target then refuses ordinary `pick` and `explore` edits with `profile-fixed-context`. Read [apply](references/apply.md) before any apply.

## Port a profile as content

`tack bundle export SOURCE:PROFILE /artifacts/profile.tar.gz` previews a content bundle: exact files, integrity, support and non-secret prerequisites; `--apply` writes it. `tack bundle inspect FILE` reads it and `tack bundle check FILE` validates it, offline and without state. `tack bundle apply FILE --project PROJECT --target-root /repo` previews registering its retained sources and applying the profile, with the same force and refusal rules as `profile apply`. Bundle operations never execute supplied code, fetch content or install packages. Read [portable content](references/bundles.md) before export or apply.
