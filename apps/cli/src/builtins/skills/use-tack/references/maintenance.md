# Maintain, check and remove

Refreshing worktrees, cleaning and removing managed links, reading removal reasons and the links in the way, and checking authored files and fixed profiles.

Replace uppercase arguments with values obtained from inspection. Examples use the installed `tack`; a source run swaps in the form `use-tack` gives. Read the text view; add `--json` only when a program parses a stable payload.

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

Refresh updates registered worktrees and their managed resources. A new worktree has no links: from it, `tack project refresh --apply` adds its root, then `tack sync` previews its links. Until then, `status --project PROJECT` there warns with `worktree-not-registered`. `state clean` removes managed links for the selected scope while retaining configuration. `state clean --pending` retries pending removals, which a link owes when its removal could not be made safely. Adapter disablement previews cleanup before changing the enabled adapter list: its scope is every project and the user target, and after `--apply` run `tack status --all`. Every cleanup view counts its actions per adapter and target, such as `cursor → app (3 roots) · 36 to remove`, then lists the first 10 actions; `--details` lists them all. `source remove` and `project remove` preview the cleanup and the intent they delete before unregistering; a project whose link stays blocked keeps `removal requested` until a second `--apply` or `state clean --pending` settles it. `state reset` previews removal of all managed links and state; `reset --apply` finalizes only after cleanup settles. Use it only when explicitly asked.

## Removal reasons and links in the way

The printed view is the result: check the status on its first line, the diagnostics and the `Next` commands. A partial operation can change healthy targets while another target fails. Each partial diagnostic has a specific `code`, such as `no-adapters-enabled` or `root-missing`.

Read the reason beside each planned removal before applying. `deselected` follows the operator's choices or an enabled profile that dropped the member, and `linked-for-user` removes a project's link to a resource the user's folder already has. `source-unhealthy` (the registered source cannot be read) and `quarantined` (the resource's own file no longer validates) mean a broken file, not a choice: fix it with `tack source check SOURCE` instead of applying the removal. So does a `deselected` beside the diagnostic `profile-layer-unresolved`: an enabled profile's file or member is broken, and the diagnostic names the check to run. A docs mount whose source or folder cannot be read is kept meanwhile.

A link whose removal could not be made safely stays on disk as a pending removal. Retry with `state clean --pending` for the same scope once the cause is fixed.

After applying, run `status` for the same scope. Fix the reported cause and retry the affected scope. Leave foreign files and drifted links in place: Tack's ownership evidence decides which paths it may remove. A recorded link changed outside Tack whose resource is no longer selected (`status` tag `evidence-changed`) is released by `sync --apply`: Tack forgets the record and keeps the link. A link Tack has no record of that is exactly the link Tack would write, such as one a clone checks out from the repository, is `unrecorded`: `sync --apply` adopts it as Tack's own and leaves it in place. Any other entry in the way is a `foreign-destination` conflict that names the link Tack would write: `git rm` it when the repository commits it, or move it away, and ignore Tack's links in `.gitignore`. A file or folder that was at a destination before Tack linked there is `hand-made`: Tack keeps it, links everything else, and `doctor` only warns. `project add` lists the hand-made entries in a new project's agent folders in its preview, before anything is linked. Ask the operator whether to keep theirs with the `tack pick exclude` that `doctor` names, which unlinks Tack's resource for every agent of that project, or to move theirs away and sync. `tack state reset --apply` answers only an explicit request to remove all Tack-managed links and state.

## Check authored files

For authoring, use one loop: write files, run the check of their command group, and repeat until clean. Each run gives one file:line report; errors exit 1 and warnings exit 0. The JSON report is not stable.

- `tack source check [SOURCE...]` checks each source: its `tack.yaml`, resources, dependency edges, the profiles it declares and, with the docs extension on, its pages. Bare, it checks the source of the current folder. A path to a file or folder inside a source checks that whole source, so a page is checked through its source.
- `tack profile check SOURCE:PROFILE` checks one profile, and `tack profile check SOURCE` every profile of a source: structure, source linkage and direct and required inventory.
- `tack bundle check FILE` checks a content bundle offline; `tack bundle inspect FILE` only reads it out.

`doctor` also reports broken declared profiles that have never been applied, and names the `profile check` to run.

## Naming a source

Every operand that names a source is read by its spelling, before any lookup:

- A path holds `/`, starts with `.` or `~`, or ends in `.yaml`, `.yml`, `.md`, `.mdx` or `.tar.gz`: `.`, `./tools`, `~/agent-setup`, `profiles/ci.yaml`. A check of paths reads no state, so CI runs `tack source check .` without `tack init`.
- A registration ID, as `tack source` lists it, names that registration.
- Any other word is a reference: a source label, such as `tools`, or `label:name` for what the source holds, such as `tools:ci`. A reference reads the registrations, read-only. A one-word target that no registration carries falls back to the folder of that name in the current folder, and the check report says so.

`source check`, `profile check`, `source relocate`, `source remove`, `profile save`, `import add --into`, `sync --source` and `script types` take this grammar. A profile checked by `SOURCE:PROFILE` resolves its companion sources from the registrations; a profile file checked by path needs the folder of each companion source as another target: `tack profile check profiles/ci.yaml ../helpers`.

For fixed target deployment, `tack profile` lists the declared profiles by the SOURCE:PROFILE that enable and apply take. Preview `tack profile apply SOURCE:PROFILE --project PROJECT --target-root /absolute/project`, then add `--apply` after review. Use `author-tack-profiles` for complete roots, isolated user contexts, replacement guards and retained inventory.

A profile can be saved from a daily selection without changing it. Preview `tack profile save SOURCE NAME --project PROJECT` (the source by its label, ID or folder) (user + one project by default), or use `--input user` / `--input project --project PROJECT`. `--apply` saves only the profile; `--edit` explicitly updates an existing one. Browse offers origin review and individual adjustment before source/name choice and final file/declaration review. To use a profile day to day, `tack profile enable SOURCE:PROFILE --project PROJECT` (or `--user`) turns it on and `tack profile disable` off. See `author-tack-profiles` for copy walkthroughs and the distinct exact-application contract.

The `bundle` command group handles content bundles. Preview `tack bundle export SOURCE:PROFILE /artifacts/profile.tar.gz`; `--apply` writes a new content artifact after file/support/prerequisite review. `tack bundle inspect FILE` reads the inventory; `tack bundle check FILE` validates offline without state or original sources. Preview `tack bundle apply FILE --project PROJECT --target-root /repo`, then add `--apply` after review. It retains verified source projections and registers fresh local identities before fixed delivery; no original sources or prior ordinary sync are required on a fresh dedicated target. Complete-root/user isolation, existing-selection force and foreign protection match source apply. No supplied code, package hook, installer or network fetch runs. Use `author-tack-profiles` for support declarations, pristine setup, artifact bounds and immutable retained-content repair.
