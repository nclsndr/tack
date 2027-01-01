# Portable profile content

`profile apply` needs registered sources. A content bundle carries copied content instead and registers fresh sources on the recipient. It is separate from `import add`, which copies upstream skills into an authored source.

## Export and check

Preview `tack bundle export tools:ci /artifacts/ci.tar.gz`: direct and required resources, source keys, exact files, sizes, modes, SHA-256 digests, provenance and setup requirements. Review the known sensitive-path findings, then repeat with `--apply`. Export never overwrites an existing file. The bundle freezes current bytes, local edits to imported skills included, and records their upstream facts as provenance.

`tack bundle inspect /artifacts/ci.tar.gz` reads its manifest, files and setup information; `tack bundle check /artifacts/ci.tar.gz` validates archive safety, integrity and the profile's direct and required inventory. Both work without state, original sources or network, and run nothing. Checksums prove integrity, not publisher authenticity.

The artifact holds `manifest.json`, the profile file, one projection per source and only the required resource and support content: whole skill folders, agent and hook files, and declared support. A program a hook finds on `PATH` is not carried: name it in the `prerequisites` of a `bundle-support` entry for the hook, and install it on the recipient. A script a hook writes out after `${TACK_HOOK_DIR}` is carried. A bundle carries no guidance skill: each projection's `tack.yaml` declares only its resources, without the source's `description` or `guidance`, so a source the bundle registers gets no `LABEL-guidance-tk`, and its `bundle-` label would make that name pass 64 characters anyway. The guidance stays with the original source. State, registration IDs, history, `.env` and credentials are excluded. Known sensitive paths such as `.git-credentials` refuse even when declared as support. Ordinary text is not certified secret-free.

## Declare support

A resource that needs more than its own files declares it in a `bundle-support` entry of its source's `tack.yaml`; an extension's skill says when one of its resources needs one. Each entry names one existing resource with `complete: true`, source-relative `files` and non-secret `prerequisites`. Nothing is executed to discover closure.

```yaml
version: 1
name: tools
skills:
  - path: skills
profiles:
  - name: ci
    path: profiles/ci.yaml
bundle-support:
  - kind: skill
    name: review
    complete: true
    files: [shared/checklist.md]
    prerequisites: [GitHub CLI]
```

A hook that names its folder with `${TACK_HOOK_DIR}` needs an entry, `kind: hook`: a script written out after it, as in `${TACK_HOOK_DIR}/check.sh`, travels without being listed, still executable. `files` lists what those scripts read and each script a command reaches with `cd`, a variable or a glob, or is `[]`: read the commands and the scripts to find them, as export does not report one left out. Without the entry, or when a named script does not exist, export stops with `profile-bundle-incomplete`; one outside the source stops it with `profile-bundle-invalid`: move it into the source.

When modules import external packages, include `package.json` and lock information and name the package in the prerequisites; materialize workspace or file dependencies. A missing helper, undeclared package facts or a computed import path produce `profile-bundle-incomplete` with a repair: add the named content. Source symlinks need explicit materialization. No package hook runs.

## Apply in a fresh dedicated environment

Provision the bundle separately, then use an explicit state directory:

```sh
tack --state-dir /var/lib/tack-ci state init
tack --state-dir /var/lib/tack-ci project add ci --repository-cwd /workspace/repo --apply
tack --state-dir /var/lib/tack-ci adapter enable cursor --apply
tack --state-dir /var/lib/tack-ci bundle apply /artifacts/ci.tar.gz --project ci --target-root /workspace/repo
tack --state-dir /var/lib/tack-ci bundle apply /artifacts/ci.tar.gz --project ci --target-root /workspace/repo --apply
```

A fresh target with only defaults needs no `source add`, prior sync or force. Repeat `--target-root` for every root of the project; a user target needs `--user --target-home /isolated/home`, as `profile apply` does, with the same isolation and force rules.

Apply validates the whole target before it retains payloads under the state directory, registers the projections under fresh `bundle-` labels and replaces the selection. Names are unique across the state: a bundle whose sources take a label or a skill or agent name that a source present holds, a built-in one or a generated skill included, is refused before anything is written. Rename the registered source's skill or agent, or remove that source, first; remove a source that holds a label. Missing members never fall back to another source. Intent and payloads remain after incomplete delivery, and later syncs retry the same inventory. Reapplying an identical artifact reuses its registrations and still needs force while intent exists; different revisions keep distinct payloads.

Bundles never clash with each other: an earlier revision, or another bundle, holds no name against a bundle. A target holds one fixed application at a time, so revisions of one bundle, and different bundles in different projects, coexist. Uniqueness holds between ordinary sources, and between any source and a bundle.

A bundle's sources hold their names only while something uses their revision, as a whole: a fixed application of one of its profiles or holding one of its resources, an include of one of its resources, an enabled profile of it, a docs attachment of one of its folders, a link Tack made or still owes the removal of, an interrupted change Tack recovers next, or the settings entry of one of its hooks for the user or a registered project. An exclude is no use. A revision nothing uses holds no name, so another source may take its names. Then `profile apply`, `pick include` and `profile enable` of that revision refuse with `profile-bundle-name-taken` before writing, as `bundle apply` does: rename the skill or agent that took the name, remove its source, or apply a later revision. `docs attach` does not check yet.

`bundle apply`, `project remove`, `state reset` and `state clean --pending` remove every revision nothing refers to any more: its payload, its registrations with their labels, and the excludes of its resources. Read `Bundle revisions` in the preview first: it lists each one that goes, and one that stays with what keeps it. A hook entry keeps its revision even after its project is removed, as the hook still runs its files. `profile apply` and `profile disable` can leave a revision unused and remove none. To roll back, apply the earlier archive again with `--force`, so keep the archives the operator may need.

## Failures

- `bundle-revision-left`: a warning. Tack could not remove a revision's payload, so the revision stays registered and the next of those commands tries again. Fix what the message names first. Applying that same bundle again writes its files again from the archive.
- `profile-bundle-name-taken`: a bundle source takes a label or a skill or agent name another source or a generated skill holds; the message names each with both sides, and each registered source that holds one with its registration ID. Rename that source's skill or agent, or remove the source with `tack source remove`, then apply again; remove a source that holds a label. `tack status` gives the same two fixes for a name that comes to clash later. A built-in or generated name stays taken, so export again from a source that renames it. `bundle export` and `bundle check` refuse a built-in or generated name with the same code.
- `profile-bundle-identity`: conflicting source keys or mappings, changed retained bytes or a foreign file at a payload path. Repair the named mapping or path, or use another dedicated target; force cannot overwrite it. For a payload folder Tack has no record of, the message names the folder: delete it once the operator agrees, then apply again.
- `source-bundle-changed` (status, sync, doctor): retained integrity failed. After an interrupted `bundle apply`, run the same command again: it finishes the revision. Otherwise, retained projections are immutable: save into an authored source instead of editing them, and never remove a payload by hand. Once nothing refers to the damaged revision, the commands above remove it.
- `profile-bundle-file-access-failed`: the bundle, the export output or a retained payload path cannot be accessed; the message names the path and the reason.
- `declaration-invalid` (export): the bundle holds docs of a source with a `docs` entry that has no `path` or no valid `name`, even one the profile does not hold. Repair the entry that `tack source check` names, then export again.
- `profile-bundle-version`: the bundle needs a compatible release, or a version 1 export.

Bundle version 1 is a gzip POSIX ustar archive of regular files and folders, at most 8 MiB compressed, 32 MiB expanded, 8 MiB per file and 5,000 entries. Unsafe, absolute or traversing paths, duplicates, case or Unicode conflicts, links, special files and bad digests refuse before the target changes.
