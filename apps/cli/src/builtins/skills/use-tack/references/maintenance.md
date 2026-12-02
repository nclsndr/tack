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

Refresh updates registered worktrees and their managed resources. A new worktree has no links: from it, `tack project refresh --apply` adds its root, then `tack sync` previews its links. Until then, `status --project PROJECT` there warns with `worktree-not-registered`. `state clean` removes managed resource and docs links for the selected scope while retaining configuration. `state clean --pending` retries pending removals, which agent links and docs mounts both owe when a removal could not be made safely. Adapter disablement previews cleanup before changing the enabled adapter list: its scope is every project and the user target, and after `--apply` run `tack status --all`. Every cleanup view counts its actions per adapter and target, such as `cursor → app (3 roots) · 36 to remove`, then lists the first 10 actions; `--details` lists them all. `source remove` and `project remove` preview the cleanup and the intent they delete before unregistering; a project whose link stays blocked keeps `removal requested` until a second `--apply` or `state clean --pending` settles it. `state reset` previews removal of all managed links and state; `reset --apply` finalizes only after cleanup settles. Use it only when explicitly asked.

## Removal reasons and links in the way

The printed view is the result: check the status on its first line, the diagnostics and the `Next` commands. A partial operation can change healthy targets while another target fails. Each partial diagnostic has a specific `code`, such as `no-adapters-enabled`, `root-missing` or a `docs-*` cause for a docs link that cannot proceed.

Read the reason beside each planned removal before applying. `deselected` follows the operator's choices, and `linked-for-user` removes a project's link to a resource the user's folder already has. `source-unhealthy` (the registered source cannot be read) and `quarantined` (the resource's own file no longer validates) mean a broken file, not a choice: fix it with `tack check <source-path>` instead of applying the removal.

A link whose removal could not be made safely stays on disk as a pending removal, for a docs mount as for an agent link. Retry with `state clean --pending` for the same scope once the cause is fixed.

After applying, run `status` for the same scope; after a docs change, also check the mount with `docs target` when it is meant for writing. Fix the reported cause and retry the affected scope. Leave foreign files and drifted links in place: Tack's ownership evidence decides which paths it may remove. A recorded link changed outside Tack whose resource is no longer selected (`status` tag `evidence-changed`) is released by `sync --apply`: Tack forgets the record and keeps the link. A link Tack has no record of that is exactly the link Tack would write, such as one a clone checks out from the repository, is `unrecorded`: `sync --apply` adopts it as Tack's own and leaves it in place. Any other entry in the way is a `foreign-destination` conflict that names the link Tack would write: `git rm` it when the repository commits it, or move it away, and ignore Tack's links in `.gitignore`. A file or folder that was at a destination before Tack linked there is `hand-made`: Tack keeps it, links everything else, and `doctor` only warns. `project add` lists the hand-made entries in a new project's agent folders before anything is linked. Ask the operator whether to keep theirs with the `tack pick exclude` that `doctor` names, which unlinks Tack's resource for every agent of that project, or to move theirs away and sync. `tack state reset --apply` answers only an explicit request to remove all Tack-managed links and state.

## Check authored files

For authoring, use one loop: write files, run `tack check PATH...`, and repeat until clean. It detects source folders, profile files, content bundles and Markdown docs. A source check includes its resource declarations, profile definitions and docs figures. Pass companion source folders in the same invocation for cross-source profile linkage; no state or registration is read. Findings use file:line locations; errors exit 1 and warnings exit 0. The JSON report is not stable. `profile inspect-bundle` reads contents; `tack check` performs full validation. Doctor also reports broken published profiles that have never been applied.

## Check a fixed profile

`tack check PROFILE_FILE [COMPANION_SOURCE...]` reports a source-published manifest and its required closure without writes or execution. Use `author-tack-profiles` to create or repair it.

For fixed target deployment, `tack profile` lists the published profiles by the SOURCE:PROFILE that apply takes. Preview `tack profile apply SOURCE:PROFILE --project PROJECT --target-root /absolute/project`, then add `--apply` after review. Use `author-tack-profiles` for complete roots, isolated user contexts, replacement guards and retained inventory.

Profiles can copy membership without changing the daily workflow's meaning. Preview `tack profile save /path/to/source NAME --project PROJECT` (user + one project by default), or use `--input user` / `--input project --project PROJECT`. `--apply` saves only the profile; `--edit` explicitly updates an existing one. Browse offers origin review and individual adjustment before source/name choice and final file/publication review. Preview `tack profile adopt SOURCE:PROFILE --project PROJECT` (or `--user`); `--apply` writes ordinary includes and project docs attachments without sync, preserving unrelated picks. Profile edits do not subscribe daily selection. Fixed contexts and user-only docs refuse. See `author-tack-profiles` for copy walkthroughs and the distinct exact-application contract.

Preview `tack profile export SOURCE:PROFILE /artifacts/profile.tar.gz`; `--apply` writes a new content artifact after file/support/prerequisite review. `tack profile inspect-bundle FILE` reads the inventory; `tack check FILE` validates offline without state or original sources. Preview `tack profile apply-bundle FILE --project PROJECT --target-root /repo`, then add `--apply` after review. It retains verified source projections and registers fresh local identities before fixed delivery; no original sources or prior ordinary sync are required on a fresh dedicated target. Complete-root/user isolation, existing-selection force and foreign protection match source apply. No supplied code, package hook, installer or network fetch runs. Use `author-tack-profiles` for support declarations, pristine setup, artifact bounds and immutable retained-content repair.
