# Maintain, check and remove

Refreshing worktrees, cleaning and removing managed links, removal reasons and links in the way, hook entries and their warnings, checks, and naming a source.

## Maintain and remove managed links

```sh
tack project refresh --project PROJECT
tack project refresh --project PROJECT --apply
tack project refresh --all
tack state clean --project PROJECT
tack state clean --project PROJECT --apply
tack state clean --pending --user
tack state clean --pending --user --apply
tack adapter disable cursor
tack adapter disable cursor --apply
tack source remove SOURCE
tack source remove SOURCE --apply
tack project remove PROJECT
tack project remove PROJECT --apply
tack state reset
tack state reset --apply
```

A new worktree has no links: from it, `tack project refresh --apply` adds its root, then `tack sync` previews its links. Until then, a bare `status` there fails with `bare-target-requires-registered-root`, and `status --project PROJECT` or `--all` from there is partial with `worktree-not-registered`. `state clean` removes managed links and the hook entries Tack wrote for the selected scope and keeps configuration; `state clean --pending` retries the removals that could not be made safely. `adapter disable` previews cleanup on every project and the user target, and lists under `Kept` the links another enabled adapter's agent harness still reads; after `--apply`, run `tack status --all`. A cleanup view counts its actions per adapter and target and lists the first 10; `--details` lists them all. A project whose link stays blocked keeps `removal requested` until a second `--apply` or `state clean --pending` settles it. `state reset` previews removal of all managed links, hook entries and state, and finalizes only after cleanup settles, removing the skills Tack generated with it: use it only when explicitly asked. Every command that removes links also removes the generated skill folders those links pointed at, once no other link or pending removal points at one, and the `state clean` preview counts them; a folder a sync wrote but could not link stays. `project remove`, a `state clean --pending` that finishes a project's removal and a `project refresh` that drops its last root also remove that project's reader caches, the compiled pages `tack docs serve` keeps in the state directory; `state reset` removes every one, and so does a `state clean --pending` that retries a removal an unfinished reset left. Each preview lists them under `Reader caches`; one marked `in use` belongs to a reader that still runs, which removes it when it stops; if that reader is killed first, delete the folder the result names. `source remove`, `project remove` and `adapter disable` leave hooks running: read [Hook entries](#hook-entries) first when one is in use.

## Removal reasons and links in the way

A partial operation can change healthy targets while another target fails; each partial diagnostic has a specific `code`, such as `no-adapters-enabled` or `root-missing`.

Read the reason beside each planned removal before applying. `deselected` follows the operator's choices or a profile that dropped the member; `linked-for-user` removes a project link the user's folder already provides. `source-unhealthy` (the source cannot be read) and `quarantined` (the resource's file no longer validates) mean a broken file: fix it with `tack source check SOURCE` instead of applying the removal. So does a `deselected` beside `profile-layer-unresolved`, which names the check to run. A docs mount whose source or folder cannot be read is kept meanwhile. A link whose removal could not be made safely stays as a pending removal: retry with `state clean --pending` once the cause is fixed.

Leave foreign files and drifted links in place: Tack's ownership evidence decides which paths it may remove.

- `evidence-changed`: a recorded link changed outside Tack and no longer selected. `sync --apply` forgets the record and keeps the link.
- `unrecorded`: exactly the link Tack would write, such as one a clone checks out. `sync --apply` adopts it.
- `foreign-destination`: any other entry in the way. `git rm` it when the repository commits it, or move it away, and ignore Tack's links in `.gitignore`.
- `hand-made`: a file or folder that was there before Tack linked. Tack keeps it, links everything else, and `doctor` warns. Ask the operator whether to keep theirs with the `tack pick exclude` that `doctor` names, which unlinks Tack's resource for every agent harness of that project, or to move theirs away and sync.

## Hook entries

A hook is not a link but entries in a harness's settings file, which the harness and the operator also edit. Tack records what it wrote, finds it again handler by handler through any rewrite of the file, and removes only that. Never edit or delete the operator's own entries to clear a warning.

A sync takes a hook out once nothing selects it. Some commands take hooks out themselves, and others leave them running:

- `state clean` and `state reset` take out the entries Tack wrote for their targets, and `project refresh` those of a worktree that left its project. The preview lists each one under `Hook entries`, per file. After a clean the picks stay, so the next sync writes the selected hooks again.
- `source remove`, `project remove` and `adapter disable` leave hooks running and list them. To avoid that, first remove the pick or disable the profile, then `tack sync --all` and `--apply`. Afterwards, `tack sync --all --apply` takes out those of a removed source, registering the project again with `--apply` those of a removed project, as its picks are gone (those in the operator's own `~/.codex/hooks.json` leave with `tack sync --user --apply` instead), and enabling the adapter again, then a sync once nothing selects them, those of a disabled adapter. `tack state clean --all --apply` takes out all of them, with every managed link: sync again after it. `status` lists the ones no sync plans under `Hook entries left running`, and under `Hook entries` each hook a harness skips, with the reason.

These warnings name the file and the hook, and `doctor` fails its `settings-entries` check on a conflict, a pending change or an owed removal:

- `settings-entry-pending` (`status` only): a sync would write, rewrite or remove entries. Preview the sync it names. After `source relocate`, a hook that runs a script beside its file (`${TACK_HOOK_DIR}` in the source) fails until that sync is applied.
- `settings-entry-drift`: a handler Tack wrote was changed, moved or removed, and Tack leaves it. Offer to update the hook in its source, or preview `tack sync --force`: it writes the hook again in place of each edited handler that still runs the same command, and beside any other. Its preview names each one; `--apply` only after a yes.
- `settings-entry-foreign`: the file already holds a group of the hook that Tack has no record of. `--force` adopts it when it matches exactly.
- `settings-entry-left`: Tack took a hook out, but an edited copy keeps running. The operator removes it by hand if they do not want it.
- `settings-entry-owed` (`status` only): a worktree left its project, but Tack could not take its hooks out. Run the `state clean --pending` it names.
- `settings-file-unreadable`, and `settings-file-unwritable` with `--apply` only: the file is not the JSON Tack expects, or is read-only. Tack wrote nothing to it and kept its records: report it, let the operator repair it, then run the command again.

## Setup warnings

These warnings keep `✓ success` and exit 0; each names its fix. Report them to the operator, and run the fix only with their approval, except the `.gitignore` lines of `link-not-ignored`.

- `resource-shadowed` (`sync`, `status`, `project add`, `doctor`): a user resource and a different project resource of one kind and name reach one harness. The message says what each harness does by its documentation, or that it is not documented. The fix it names, `tack pick exclude SOURCE:KIND:NAME --project NAME`, keeps the user's; `--user` on the other one keeps the project's. In a project with a fixed profile it names that `--user` exclude, since the project refuses picks.
- `projects-unmatched` (`sync`, `status`, `project add`, `doctor`): a resource's `projects` metadata names no registered project. A command about the user alone does not report it. Register it with the `tack project add NAME` it names, or fix the name in the source.
- `root-source-unregistered` (`project add`, `doctor`): the project's root has a `tack.yaml` no registered source reads, so its resources are not linked. The repository is both a source and a project, and these are two registrations: `project add` never registers the source. `tack source add PATH` with the path the warning names, the main clone, registers it; it needs the operator. Never register a worktree as the source: every worktree holds the same `tack.yaml`, and the source breaks when its worktree goes.
- `link-not-ignored` (`status`, `doctor`): Git neither ignores nor tracks some of the paths Tack keeps in a project, links and docs mounts alike. A committed link is the project's choice and is not reported. Tack writes no ignore file: after a sync, run `tack status --project NAME --details`, the fix it names, and add each line under "For .gitignore in project NAME" that the project's `.gitignore` lacks, such as `/.tack/` and each harness link. Create the file if there is none; never rewrite or reorder its other lines. Skip a project that commits its links on purpose: Git tracks some of them, or its agent instructions say so. Search tools that honour `.gitignore` then skip the docs mounts: search them with `tack docs search`, or `rg --no-ignore --hidden -L PATTERN`.

`source check` has a warning of its own in its report, `nested-source-not-read`: a folder below the source has its own `tack.yaml`, which the check skips. The check it names reads both. A skill folder's `tack.yaml` and a built-in source are not reported; a vendored source keeps the warning.

## Check authored files

Loop: write files, run the check of their command group, repeat until clean. Each run gives one file:line report; errors exit 1 and warnings exit 0. The JSON report is not stable.

- `tack source check [SOURCE...]` checks each source: its `tack.yaml`, resources, the scripts its hooks name beside their file, dependency edges, declared profiles and, with the docs extension on, its documents. Bare, it checks the source of the current folder; a path to a file or folder inside a source checks that whole source.
- `tack profile check SOURCE:PROFILE` checks one profile, and `tack profile check SOURCE` every profile of a source. `doctor` names it for a broken declared profile.
- `tack bundle check FILE` checks a content bundle offline; `tack bundle inspect FILE` only reads it.

## Naming a source

Every operand that names a source is read by its spelling, before any lookup:

- A path holds `/`, starts with `.` or `~`, or ends in `.yaml`, `.yml`, `.md`, `.mdx` or `.tar.gz`: `.`, `./tools`, `~/agent-setup`, `profiles/ci.yaml`. A check of paths needs no state, so CI runs `tack source check .` without `tack init`; with a state, a source check also compares the folder with the registered sources. A label, a skill or agent name, or the name of a skill Tack generates that one of them holds is an error, so a second checkout of a registered source fails with `source-label-clash` and `resource-name-taken`.
- A registration ID, as `tack source` lists it, names that registration.
- Any other word is a reference: a source label, such as `tools`, or `label:name` for a profile or an imported skill the source holds, such as `tools:ci`. A reference reads the registrations, read-only. A one-word target no registration carries falls back to the folder of that name in the current folder, and the check report says so.

`source check`, `profile check`, `source relocate`, `source remove`, `profile save`, `import add --into`, `sync --source` and `script types` take this grammar. A profile file checked by path needs the folder of each companion source as another target: `tack profile check profiles/ci.yaml ../helpers`.

## Profiles and bundles

The `author-tack-profiles` skill owns these; read it before running any of them. `tack profile save SOURCE NAME --project PROJECT` previews copying a daily selection into a profile. `tack profile apply SOURCE:PROFILE --project PROJECT --target-root /absolute/project` previews a fixed, one-way application. `tack bundle export SOURCE:PROFILE FILE` previews a content bundle, and `tack bundle apply FILE --project PROJECT --target-root /repo` previews applying one. Each writes only with `--apply`, after review. `bundle apply`, `project remove`, `state reset` and `state clean --pending` also remove each earlier bundle revision nothing refers to, and list it in their preview. `bundle-revision-left` means Tack could not remove one's files: fix what the message names, then run the command again.
