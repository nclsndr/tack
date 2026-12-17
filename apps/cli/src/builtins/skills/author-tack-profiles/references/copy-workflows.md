# Copy workflows

Enable turns a live layer on for one project or the user, and disable turns it off; picks never change. Save writes a source profile and its declaration. Apply retains exact inventory for a complete dedicated target. None of them runs resource content.

Selection copies omit built-in skills and say so in the preview. They hold no skill Tack generates either: an exclude of a `generated:` skill is not saved and blocks no save.

## CI agent for one repository

Agents preview the copy without a terminal:

```sh
tack profile save tools ci-review --project demo
tack profile save tools ci-review --project demo --apply
```

`--input user+project` is the default; `--project` may be omitted inside the intended registered repository. `--input project --project demo` leaves personal user picks out of CI. The command copies the whole chosen input; `--edit` updates an existing profile after its diff is reviewed, and a new name that collides is refused. Saves to one source are serialized: a concurrent save or an intervening file edit fails with `profile-save-conflict`; reload before retrying.

For the operator, `tack explore`, `d`, then "User + project … (default)" under "Save selection as profile" does the same, with origins shown, `i` and `x` to adjust members and a review of the file and declaration diff before save. Cancelling at any review leaves files, picks and links unchanged.

Later picks and new source defaults never rewrite the saved file. An edit of the file reaches the next sync of every target it is enabled for; a fixed target needs an explicit reapply.

## General or repository-bound VPS

Choose user-only for a general toolbox:

```sh
tack profile save tools toolbox --input user
```

A repository-bound agent can keep user + one deployment project, then remove user resources in `tack explore`. Every external member keeps its source qualifier, even when globally unique. Missing or clashing source labels need a distinct `name` in their declarations; registration IDs are never substituted.

## Use a team profile day to day

```sh
tack profile enable tools:ci-review --project demo
tack sync --project demo
tack sync --project demo --apply
```

The members join the project's selection at every sync, as the file lists them then, so a `git pull` in the source reaches the next sync preview. A teammate's own excludes and includes win, and `tack profile disable tools:ci-review --project demo`, then a sync, returns to exactly their own selection. Enable lists the includes that equal a member: `tack pick remove` each one the profile should own.

To share a setup this way, save it project-only, or keep the combined input after reviewing origins. The teammate registers the same sources, then enables the profile. A fixed target refuses enabling.
