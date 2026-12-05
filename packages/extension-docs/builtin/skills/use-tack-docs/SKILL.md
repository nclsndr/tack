---
name: use-tack-docs
description: Attach, search, read and write the docs of a project with Tack's docs extension. Use for any `tack docs` command - list, attach, detach, configure, search, target, icons, serve, review wait - and for `tack source check` on the source of Markdown pages. The `write-reader-figures` skill teaches figures; the `use-tack` skill covers every other `tack` command.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: default
---

# Use Tack docs

Docs are folders of Markdown a source declares. Attach them to a project and every worktree of the project gets a link to them under `.tack/docs`, so agents read and search the same files people edit. This skill ships with the docs extension and is linked while it is on.

Replace uppercase arguments with values obtained from inspection. Examples use the installed `tack`; a source run swaps in the form the `use-tack` skill gives. Read the text view; add `--json` only when a program parses a stable payload; of the docs commands only `docs review wait` has one.

Read-only commands: `tack docs --project PROJECT`, `tack docs search "QUERY" --project PROJECT --limit 5` and `tack docs target --project PROJECT`.

## Attach documentation

Declare documentation in the registered source's top-level `tack.yaml`:

```yaml
version: 1
name: team-knowledge
skills:
  - path: skills
docs:
  - name: handbook
    path: knowledge
```

The path is source-relative. Plain Markdown needs no frontmatter or reader configuration. A `tack.yaml` with `docs` and a folder named for another kind also needs that kind's key (`skills: []` when the folder is ordinary content, as the example shows with a `skills` entry).

Read the reference for the topic of the task:

- [declare docs](references/declare-docs.md): the `docs` key of `tack.yaml`, its `reader` settings, the `.` entry, overlap and its catalog issue.
- [docs maintenance](references/docs-maintenance.md): docs mounts in sync, removal, cleanup, status and explore, and what stays while docs is off.
- [review a page](references/review.md): give a page's link and receive the comments and answers a person sends from the reader, with `tack docs review wait`. Read it before sharing a page or waiting for a review.
- [docs in profiles](references/docs-in-profiles.md): docs in profiles, fixed contexts and bundles.

Docs is an extension, off until `tack extension enable docs` turns it on for the machine. While it is off, every `docs` command and `sync --no-docs` fail with `extension-disabled`, and `next` names that command.

```sh
tack extension enable docs
tack docs attach handbook --project PROJECT
tack docs configure --project PROJECT --default handbook
tack sync --no-adapters --project PROJECT
tack sync --no-adapters --project PROJECT --apply
tack docs target --project PROJECT
```

A docs resource is identified by source registration ID and name. Use `source:name` when the name is ambiguous; the source can be its label or registration ID. `docs configure --destination RELATIVE_PATH` changes the project-relative destination base; like every `docs` command except `docs icons` it takes `--project PROJECT` or the registered project containing the current directory or `--cwd PATH`. A destination that is absolute or leaves the project root fails with `docs-destination-invalid`. Reconcile afterward.

`docs search` matches every query term, case-insensitively, across saved content and paths. The query is at most 512 characters, `--limit` is 1 to 50 and defaults to 10, and `--type`, `--status` and `--tag` filter on exact metadata. A project with no attached docs is incomplete, with `complete: false` and a `setup` object naming the `tack docs attach` command that closes the gap.

Write files, run `tack source check SOURCE`, and repeat until clean. Pages are checked through their source: name it by its label, or give the path of the page or its folder, which checks the source that holds it. A path needs no state and no browser. The check covers the source's resources, declared profiles and every docs page; a folder of Markdown in no source is refused with `check-not-a-source`. Findings have file:line locations; errors exit 1, warnings exit 0. Figures, icons and author components use the reader's static rules without running a page; they run only while the docs extension is on, and otherwise the check says so with an info `extension-needed`. Unknown icons produce `icon-unknown`; misused components and imports from `@rspress/core/theme` or `@rspress/core/runtime` produce `component-issue`: import components from `@tackup/docs`. Computed props produce `figure-not-checked`; unavailable inputs produce `check-path-unavailable`. A folder of skills without `tack.yaml` produces the warning `check-not-a-source` and gives the same advice as a bare `tack source add PATH`: a JSON declaration for `--config` read from its layout, a skills entry `.` for skill folders at its top or one entry per folder named after a kind, and the folder above for a `SKILL.md` at PATH. The `write-reader-figures` skill teaches figure authoring.

`tack docs icons [WORD]` lists the Lucide icons a document may draw with `<Icon name>`, by category, with the Lucide version they come from; a word filters names, categories and old Lucide names. It needs no project. Pick names from it rather than from memory.

Detach with `tack docs detach handbook --project PROJECT`, then preview and apply docs reconciliation. Detaching the default writing resource clears the default. Use `tack docs configure --project PROJECT --clear-default` to clear it without detaching.

## Search and write documentation

Search returns bounded excerpts with physical source paths and line ranges. Read the cited files before relying on their contents or editing them. Check `complete` and `issues` (add `--json` when the text view hides them): an incomplete search does not show that a result is absent. Narrow with `--type`, `--status` or `--tag` when the project uses those metadata fields.

Write documentation to the verified `destinationPath` from `docs target`. It resolves to the attached source, so other projects attached to that source share the change. With no default writing resource, inspect `docs` and select one with `--name SOURCE:NAME` (the source is its label or registration ID). An absent or redirected mount needs repair; write only to the verified destination. `tack docs serve --project PROJECT --no-open --port 0` prints a local reader URL, then stays in the foreground until interrupted, so run it in the background. To link one page, add `--page` with the page's path in its source, docs folder included (`knowledge/oncall.md`, not `oncall.md`), and give the URL printed under Page; never build a page URL by hand.
