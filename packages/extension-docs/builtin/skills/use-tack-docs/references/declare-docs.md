# Declare docs in a source

The rules of the `docs` key of a source's `tack.yaml`. The `manage-tack-sources` skill owns the rest of the declaration: the label, the other resource keys, paths, patterns, overlap, nested sources and catalog issues. Run `tack source check SOURCE` after each change and repeat until clean.

## Entries

A `docs` entry has `name`, `path` to a folder inside the source and an optional `reader`, and takes no `include` or `exclude` patterns. A path of another type is refused with `declaration-path-wrong-type`.

A source may declare `docs` alone; it is a resource key, so no `source-declares-no-resources` warning. A folder named for another kind, such as `skills/`, still needs that kind's key, or the source reports `declaration-resources-undeclared`: write `skills: []` when the folder is ordinary content.

```yaml
version: 1
name: team-knowledge
skills: []
docs:
  - name: handbook
    path: knowledge
  - name: operations
    path: runbooks
```

The docs references are `handbook` and `operations`. Projects attach them separately with `tack docs attach`.

## Reader settings

A `reader` key, an inline mapping or a source-relative `.yaml` file, tunes which documents load, navigation, layouts and components (reader settings: https://tackup.dev/docs/reference/docs#reader-settings). Its keys are `content`, `navigation`, `layouts` and `components`. Types, statuses and tags are not settings: write them in each document's frontmatter, as free text. A component module imports `Icon`, `Callout`, `Tabs`, `Tab` and `Term` from `@tackup/docs`; `Icon` names are typed, and written literally so the reader bundles them. Writing the documents themselves is the `write-reader-figures` skill.

Use its `content` setting to choose documents inside a docs resource, since the entry takes no patterns. Each `content` entry has a `root`, which resolves from the source folder, and optional `include` (every document when absent) and `exclude` lists, matched against paths relative to that `root`. The patterns follow the rules of `include` and `exclude` in the `tack.yaml` reference of `manage-tack-sources`: `drafts` covers everything below that folder, `*.md` only the top of `root`, and `exclude` always wins. One rule differs: a wildcard in `exclude` leaves out only the names at its own level, so `drafts/*` keeps `drafts/old/plan.md`; write `drafts` to leave out everything below. To leave something out, name it in `exclude`. To leave out a folder but keep a part of it, add an entry for that part:

```yaml
version: 1
name: team-knowledge
docs:
  - name: handbook
    path: knowledge
    reader:
      content:
        - root: knowledge
          exclude: ["drafts", "archive"]
        - root: knowledge/archive/decisions
```

The reader refuses any other key, an empty pattern, a pattern that starts with `!` or `/`, and a path that leaves the docs resource or the source: the docs resource then loads no document. While docs is on, `tack source check SOURCE` reports it as `reader-settings-invalid`, with the reader's reason and what to edit, and `tack docs --project PROJECT` lists the resource as unavailable. While docs is off, the settings are not checked and break nothing.

A `navigation`, `layouts` or `components` module that does not compile, or that imports a file or a package that cannot be found, is refused the same way: its docs resource loads no document, in the reader, in `docs search` and in `docs`.

`Navigation` receives `pages`, `current` and `children`: the pages that match the search and filters, across every attached docs resource, the page on screen, and the built-in page list. Each layout receives `page` and `children`: the page on screen and its content. A document names its layout with `layout` in its frontmatter; the one named `default` applies to the others.

## What documents import

A document loads when the reader can load everything it imports, through the `.mdx` files it includes too: each file exists inside the source, each package is installed in a `node_modules` folder the document can reach, and each module compiles. One bad import skips that document alone; the other documents of the resource load. React, React DOM, `@mdx-js/react` and `@tackup/docs` come from the reader; Tack installs no other package.

- `tack source check SOURCE` reports it as the error `document-load`, in the file and on the line of the import. Fix that line, or the file it names, and check again.
- `docs search` lists it under Coverage issues and `docs` under the documents that failed to load, and both exit 1. A skipped document gives no hit.
- In `docs serve`, the page's own URL shows "Page skipped" and the reason, and the page comes back there once the cause is fixed. After you install a package, save any file of a source: the running reader does not watch `node_modules`.

The warning `document-imports-unchecked` at a docs entry means `@tackup/docs` is not installed, so only relative imports were followed, to a file that must exist inside the source, and search keeps the other documents. A clean check does not then prove that the pages load: `tack doctor` names the command that installs the package.

## The source folder

A `docs` entry `.` makes the whole source folder one docs resource, named by the entry's `name`. Like any `.` entry it declares that one kind: `tack source check` refuses each other resource key with `declaration-schema-invalid`.

```yaml
version: 1
name: handbook
docs:
  - name: handbook
    path: .
```

A docs walk passes over dot, underscore and `node_modules` names, so `_drafts/` and `.git/` stay out. It skips the folder of another source silently, without the `declaration-reaches-source` finding a skills or agents walk reports.

## Overlap

Docs overlap like any other entry. A `skills` entry with `exclude: ["handbook"]` may hold a docs entry `skills/handbook`, but a docs entry takes no `exclude`, so a docs folder that holds or equals another entry's path, a profile file included, is refused with it as `declaration-path-overlap`. Give the docs their own folder.

## Issues

`declaration-invalid` is a `docs` key that is not a list, or a docs entry with an unknown key or a bad `name`. Fix it as the message says.

## Declaration creation

`tack source add PATH --config '<json>'` takes `docs` entries like every other key. For a source with skills under `personal/skills` minus archived folders and a handbook, pass:

```json
{
  "name": "personal",
  "skills": [{ "path": "personal/skills", "exclude": ["**/_*/**"] }],
  "docs": [{ "name": "handbook", "path": "team/handbook" }]
}
```

A bare `tack source add` on a folder without `tack.yaml` suggests a declaration read from its top: for a `docs` folder beside skill folders, it suggests a source of its own with a `.` entry.

## Name clashes

Two sources may each declare docs named `handbook`. A bare `handbook` is then ambiguous: choose one with `tack docs attach quality-tools:handbook --project PROJECT`, the source by its label or registration ID. Both can be attached and mounted side by side, at `.tack/docs/LABEL/handbook` each.

A source has no mount path when another source declares the same label, such as a second checkout of one source: neither has it, attaching their docs fails with `docs-source-unlabeled`, and a sync mounts none of them. Remove the duplicate with `tack source remove`, or change its `name`.

## The guidance skill

A source with `guidance` gets a `LABEL-guidance-tk` skill in each project that mounts its docs, even when docs are all the project links from it. The skill names each docs mount of the source by path, its description asks agents to load it before they edit any file of the source, docs included, and it says how to search the mounts, which `find -type f`, `grep -r` and `git ls-files` do not enter. While docs is off, it names no mounted folders.
