# Declare docs in a source

The rules of the `docs` key of a source's `tack.yaml`. The `manage-tack-sources` skill owns the rest of the declaration: the label, the other resource keys, paths, patterns, overlap, nested sources and catalog issues. Run `tack source check SOURCE` after each change and repeat until clean.

## Entries

Docs are folders of Markdown that need no frontmatter or configuration. A `docs` entry has `name`, `path` to a folder and an optional `reader`. It takes no `include` or `exclude` patterns. The path is source-relative and must be a folder inside the source; another type is refused with `declaration-path-wrong-type`.

Every key but `version` and `name` is optional, so a source may declare `docs` alone, and a `docs` key is a resource key: a source with one does not warn with `source-declares-no-resources`. A source that declares only `docs` still has its folders checked: a folder named for another kind, such as `skills/`, needs that kind's key, or the source reports `declaration-resources-undeclared`. Write `skills: []` when the folder is ordinary content.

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

A `reader` key, an inline mapping or a source-relative `.yaml` file, tunes navigation and components (reader settings: https://tackup.dev/docs/reference/docs#reader-settings). Use its `content` settings to filter documents inside a docs resource, since the entry takes no patterns. A component module imports `Icon`, `Callout`, `Tabs`, `Tab` and `Term` from `@tackup/docs`; `Icon` names are typed, and written literally so the reader bundles them. Writing the pages themselves is the `write-reader-figures` skill.

## The source folder

A `docs` entry `.` makes the whole source folder one docs resource, named by the entry's `name`. Like any `.` entry it declares that one kind: `tack source check` refuses each other resource key with `declaration-schema-invalid`.

```yaml
version: 1
name: handbook
docs:
  - name: handbook
    path: .
```

A docs walk passes over dot, underscore and `node_modules` names, so `_drafts/` and `.git/` stay out. It skips the folder of another source silently, without the `declaration-reaches-source` finding a skills, commands or context walk reports.

## Overlap

Docs overlap like any other entry. A `skills` entry with `exclude: ["handbook/**"]` may hold a docs entry `skills/handbook`, but a docs entry takes no `exclude`, so a docs folder that holds or equals another entry's path is refused with it, with `declaration-path-overlap`. Give the docs their own folder. A profile file inside a docs folder overlaps the entry too, and since the entry cannot exclude it, the profile file must move.

## Issues

`declaration-invalid` is a `docs` key that is not a list, or a docs entry with an unknown key or a bad `name`. Fix it as the message says.

## Declaration creation

`tack source add PATH --config '<json>'` takes `docs` entries like every other key. For a source with skills under `personal/skills` minus archived folders and a handbook, pass:

```json
{
  "version": 1,
  "name": "personal",
  "skills": [{ "path": "personal/skills", "exclude": ["**/_*/**"] }],
  "docs": [{ "name": "handbook", "path": "team/handbook" }]
}
```

A bare `tack source add` on a folder without `tack.yaml` suggests a declaration read from its top: for a `docs` folder beside skill folders, it suggests a source of its own with a `.` entry.

## Name clashes

Two sources may each declare docs named `handbook`. A bare `handbook` is then ambiguous: choose one with `tack docs attach quality-tools:handbook --project PROJECT`, where the source is its label or registration ID. Distinct source-qualified docs mounts can coexist. Attaching changes state at once, so register a test project before you try it.

## The sources skill

The `tack-sources` skill that `tack sync` writes for each project lists a source whose only linked resource is docs, and names each docs mount of a source by path. While docs is off, it lists no mounted folders.
