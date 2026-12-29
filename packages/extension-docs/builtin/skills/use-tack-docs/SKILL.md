---
name: use-tack-docs
description: Attach, search, read and write the docs of a project with Tack's docs extension. Use for any `tack docs` command - list, attach, detach, configure, search, target, icons, serve, review wait - and for `tack source check` on the source of Markdown documents. The `write-reader-figures` skill teaches figures; the `use-tack` skill covers every other `tack` command.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: default
---

# Use Tack docs

Docs are folders of Markdown a source declares. Attach them to a project and every worktree of the project gets a link to them at `.tack/docs/SOURCE_LABEL/NAME`, the same path on every machine, so agents read and search the same files people edit. The `use-tack` output and preview rules hold here. Of the docs commands, only `docs review wait` has a stable JSON payload.

Docs is an extension, off until `tack extension enable docs` turns it on for the machine. While it is off, every `docs` command and `sync --no-docs` fail with `extension-disabled`.

Read-only: `tack docs --project PROJECT` lists the attachments, `tack docs search "QUERY" --project PROJECT --limit 5` searches them and `tack docs target --project PROJECT` resolves the writing target. Every `docs` command except `docs icons` takes `--project PROJECT`, or uses the registered project containing the current directory or `--cwd PATH`. PROJECT is a registered project's name, as `tack project` lists it, never a path such as `.`; inside the project, leave `--project` out.

Read the reference for the topic of the task:

- [declare docs](references/declare-docs.md): the `docs` key of `tack.yaml`, its `reader` settings, the `.` entry, overlap and its catalog issue.
- [docs maintenance](references/docs-maintenance.md): docs mounts in sync, removal, cleanup, status and explore, and what stays while docs is off.
- [review a page](references/review.md): give a page's link and receive the comments and answers a person sends from the reader, with `tack docs review wait`. Read it before sharing a page or waiting for a review.
- [docs in profiles](references/docs-in-profiles.md): docs in profiles, fixed targets and bundles.

## Attach documentation

Declare documentation in the registered source's `tack.yaml`; plain Markdown needs no frontmatter or configuration:

```yaml
version: 1
name: team-knowledge
skills:
  - path: skills
docs:
  - name: handbook
    path: knowledge
```

`tack docs attach`, `docs detach` and `docs configure` save at once; `sync` then mounts or unmounts, and links or unlinks the guidance skill of a source the project reaches only through its docs (`sync --no-adapters` mounts alone):

```sh
tack docs attach handbook --project PROJECT
tack docs configure --project PROJECT --default handbook
tack sync --project PROJECT
tack sync --project PROJECT --apply
tack docs target --project PROJECT
```

A docs resource is identified by its source and name: use `source:name` when the name is ambiguous, the source by its label or registration ID. `docs configure --destination RELATIVE_PATH` changes the project-relative mount folder; an absolute one, or one that leaves the project root, fails with `docs-destination-invalid`. Sync afterward.

Detach with `tack docs detach handbook --project PROJECT`, then preview and apply the sync. Detaching the default writing resource clears the default; `tack docs configure --project PROJECT --clear-default` clears it without detaching.

## Search and write documentation

`docs search` matches every query term, case-insensitively, across content and paths: at most 512 characters, `--limit` 1 to 50 (default 10), and `--type`, `--status` and `--tag` filter on exact metadata. It returns excerpts with line ranges, citing each file through its mount (`.tack/docs/LABEL/NAME/...`, a path to share) with its source path beside it: read the cited files before relying on or editing them. A project with no attached docs is incomplete and names the `tack docs attach` that closes the gap; an incomplete search does not prove absence.

Write documentation only to the verified destination `docs target` resolves. It is the attached source, so other projects attached to it share the change. With no default writing resource, list `docs` and pass `--name SOURCE:NAME`. An absent or redirected mount needs repair first. Frontmatter is optional: `title`, `type`, `status` and `tags` take any text, so reuse the values `docs search` hits show. Quote a value that holds a colon and a space. `tack docs serve --project PROJECT --no-open --port 0` prints a local reader URL and stays in the foreground until interrupted: run it in the background.
To link one page, add `--page` with the path of its document in its source, docs folder included (`knowledge/oncall.md`, not `oncall.md`), and give the URL printed under Page. Never build a page URL by hand: its path is the document's path inside the docs resource (`oncall`), not on disk, as [review a page](references/review.md) details.

`tack docs icons [WORD]` lists the Lucide icons a document may draw with `<Icon name>`; a word filters names, categories and old Lucide names. Pick names from it, never from memory.

## Check documents

Write files, then run `tack source check SOURCE` until clean. Name the source by its label, or give the path of a document or its folder, which checks the whole source that holds it, without state or a browser. The check covers resources, declared profiles, every document and the `reader` settings; a folder in no source is refused with `check-not-a-source`. Findings have file:line locations; errors exit 1, warnings exit 0. Document and `reader` rules run only while docs is on (otherwise an info `extension-needed`): `icon-unknown`, `component-issue` (also an import from `@rspress/core/theme` or `/runtime`: import from `@tackup/docs`), `figure-not-checked` for a computed prop, `metadata-unreadable` for frontmatter the reader ignores (a warning: the document loads without it), `reader-settings-invalid` for a setting the reader refuses or a module it names that does not compile (an error: the docs resource loads no document), `document-load` for an import the reader cannot load (an error: the reader, `docs search` and `docs` skip that document alone), `document-imports-unchecked` when `@tackup/docs` is not installed (a warning: `tack doctor` names the install command), `check-path-unavailable` for an input it cannot read. The `write-reader-figures` skill teaches figures and page components.
