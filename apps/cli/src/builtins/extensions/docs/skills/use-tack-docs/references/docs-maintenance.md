# Docs mounts in sync, removal and status

How the docs extension takes part in the commands the `use-tack` skill teaches. Every rule of that skill holds here: preview before `--apply`, read the text view, follow `Next`.

## The extension

`tack extension enable docs` turns docs on for the machine. The extension ships `use-tack-docs` and `write-reader-figures` through its own built-in source, `tack-docs`, in the catalog while docs is on: enabling names `sync --user --apply` to link them, and `tack extension disable docs` unlinks them at once. While docs is off, every `docs` command and `sync --no-docs` fail with `extension-disabled`.

Docs off keeps what it made. Sync and project refresh leave its mounts as they are, `status` lists them in `keptMounts` and the doctor `links` check fails for one that is gone or changed, status has no `docsDestination`, the sources skill lists no mounted folders, doctor has no `docs` check, explore lists no docs, and `tack check` runs no page rule (it says so with an info `extension-needed`). `profile apply` keeps a profile's docs in its inventory without mounting them. The next sync after turning docs on plans the mounts again, without applying the profile again.

## Stay in scope

Attach, detach or mount only what the request names. `tack docs attach`, `docs detach` and `docs configure` persist at once, with no preview. `tack catalog --kind docs` lists the docs resources, and `tack docs` also accepts `list` and `ls`.

In a checkout that the `prepare-tack-checkout` skill linked, when the task writes documentation, run `tack docs target` and write only there.

## Sync

`sync --no-adapters` plans only docs mounts, for a project: it cannot be combined with `--adapter`, `--no-docs` or `--user`. `sync --no-docs` plans only resource links. `--source SOURCE` plans that source's docs mounts with its links.

Apply a preview with the flags that made it: `--apply` alone widens a `--no-adapters` or `--no-docs` preview to everything. The plan's `options` echoes the `--no-docs` it was made with, and `resources: null` means `--no-adapters`.

`status --project PROJECT --details` prints the project's `.gitignore` lines; when docs are attached, they include the docs mount folder (`/.tack/` by default), which ends with `/`, unlike the line of each link.

## Removal and cleanup

The `source remove` preview lists the source's docs mounts everywhere and the docs attachments that go. The `project remove` preview lists the project's docs mounts and docs attachments. After `source relocate`, reconcile docs links too.

`state clean` removes managed docs links for the selected scope with the agent links. A docs mount whose removal could not be made safely stays on disk as a pending removal, as an agent link does; retry with `state clean --pending` once the cause is fixed.

A partial result names a `docs-*` code for a docs link that cannot proceed. After a docs change, check the mount with `tack docs target` when it is meant for writing.

## Explore

In `tack explore`, `a` attaches or detaches docs. Like `i` and `x`, it toggles: the key that staged a change unstages it. On a group already saved that way, `a` detaches docs.
