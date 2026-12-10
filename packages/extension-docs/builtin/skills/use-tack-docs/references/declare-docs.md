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

A `reader` key, an inline mapping or a source-relative `.yaml` file, tunes navigation and components (reader settings: https://tackup.dev/docs/reference/docs#reader-settings). Use its `content` settings to filter documents inside a docs resource, since the entry takes no patterns. A component module imports `Icon`, `Callout`, `Tabs`, `Tab` and `Term` from `@tackup/docs`; `Icon` names are typed, and written literally so the reader bundles them. Writing the documents themselves is the `write-reader-figures` skill.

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

Docs overlap like any other entry. A `skills` entry with `exclude: ["handbook/**"]` may hold a docs entry `skills/handbook`, but a docs entry takes no `exclude`, so a docs folder that holds or equals another entry's path, a profile file included, is refused with it as `declaration-path-overlap`. Give the docs their own folder.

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

Two sources with the same label, such as two checkouts of one source, would mount the same name at one path. `tack docs attach` refuses the second with `docs-mount-path-clash`, and a sync that meets such a pair mounts neither and keeps their existing links: remove the duplicate with `tack source remove`, or change one source's `name`. A source whose label is reserved has no mount path (`docs-source-unlabeled`).

## The guidance skill

A source with `guidance` gets a `LABEL-guidance` skill in each project that mounts its docs, even when docs are all the project links from it. The skill names each docs mount of the source by path, its description says the guidance covers docs, and it says how to search the mounts, which `find -type f`, `grep -r` and `git ls-files` do not enter. While docs is off, it names no mounted folders.
