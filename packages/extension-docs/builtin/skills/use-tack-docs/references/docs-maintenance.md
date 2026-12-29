# Docs mounts in sync, removal and status

How the docs extension takes part in the commands the `use-tack` skill teaches; its rules hold here.

## The extension

The extension ships `use-tack-docs` and `write-reader-figures` through its built-in source `tack-docs`: `tack extension enable docs` links them and `tack extension disable docs` unlinks them. Disable also names, per project, the guidance skills of sources a project reached only through a docs mount: their links stay until the `tack sync --project` its Next names.

Docs off keeps what it made. Sync and project refresh leave its mounts as they are, `status` lists them in `keptMounts` and the doctor `links` check fails for one that is gone or changed, status has no `docsDestination`, the guidance skills name no mounted folders, doctor has no `docs` check, explore lists no docs, and `tack source check` checks no document and no `reader` settings (it says so with an info `extension-needed`). `profile apply` keeps a profile's docs in its inventory without mounting them. The next sync after turning docs on plans the mounts again, without applying the profile again.

## Stay in scope

Attach, detach or mount only what the request names. `tack docs attach`, `docs detach` and `docs configure` persist at once, with no preview. `tack catalog --kind docs` lists the docs resources, and `tack docs` also accepts `list`.

In a checkout that the `prepare-tack-checkout` skill linked, when the task writes documentation, run `tack docs target` and write only there.

## Sync

`sync --no-adapters` plans only docs mounts, for a project: it cannot be combined with `--adapter`, `--no-docs` or `--user`. `sync --no-docs` plans only resource links. `--source SOURCE` plans that source's docs mounts with its links.

Apply a preview with the flags that made it: `--apply` alone widens a `--no-adapters` or `--no-docs` preview to everything.

`status --project PROJECT --details` prints the project's `.gitignore` lines; when docs are attached, they include the docs mount folder (`/.tack/` by default), which ends with `/`, unlike the line of each link.

## Removal and cleanup

The `source remove` and `project remove` previews list the docs mounts and attachments that go. Removing a source's last mount also removes its emptied folder under the docs destination. After `source relocate`, sync docs mounts too. A changed source label moves its mounts: the next sync previews the old link to remove and the new one to create, as do mounts an earlier release placed under a registration ID. `project rename` keeps the project's attachments, mounts and reviews. `state clean` removes docs mounts with the agent links; a mount whose removal could not be made safely stays as a pending removal for `state clean --pending`.

A partial result names a `docs-*` code for a docs link that cannot proceed. After a docs change, check the mount with `tack docs target` when it is meant for writing.

## Explore

In `tack explore`, `a` toggles attaching docs, like `i` and `x`; on a group already saved that way, `a` detaches docs.
