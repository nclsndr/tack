---
name: manage-tack-sources
description: Author Tack sources, folders of skills, agents and hooks. Use before editing any file inside a source, to check its maintainers first, and to create or register a source, declare resources in tack.yaml, set dependencies, resolve name clashes or fix catalog issues.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: default
---

# Manage Tack sources

A source is a directory that holds resources. It is the only grouping Tack has: a resource is identified by its source, its kind and its name. This skill creates, changes and registers sources. `use-tack` operates Tack (pick, sync) and owns the output and preview-before-`--apply` rules. `author-tack-profiles` owns `profiles` and `bundle-support`. Tack's state files are Tack's to write.

## Before changing a source

Read its `maintainers` and `guidance` and follow them: a linked source with guidance has its own generated `LABEL-guidance-tk` skill that holds both, and `tack source --json` gives them for any source. `maintainers` is descriptive contact information, not an edit permission or a resource grouping. Work within the operator's requested scope. Tack's own built-in source stays as shipped.

```sh
tack source            # each source: label, guidance, maintainers, path, health, declarations
tack catalog --details # resources, the declared path that found each, and issues to fix
```

`catalog` exits 1 while any issue remains, and `source` stays healthy when a declaration has problems: read `issues` and every declaration's `problems` before you report success.

## Declare resources in `tack.yaml`

Tack reads resources only from the `tack.yaml` at the top of the source. A folder is never read because of its name: `skills/` means nothing until a declaration names it. List each folder that holds resources under its kind; a folder of one kind alone declares itself as `.`, such as `skills: [{ path: . }]`. A subfolder with its own `tack.yaml` is another source.

```yaml
version: 1
name: quality-tools
skills:
  - path: skills
    exclude: ["**/_*/**"]
```

`version: 1` is the only version. Every key but `version` and `name` is optional. `name` is the label every reference writes, the source's own edges included, as in `quality-tools:skill:review`: up to 64 lowercase letters, digits and single hyphens, never taken from the folder. `description` (one sentence, at most 160 characters; limits warn), `guidance`, `maintainers` and `depends-on` describe the source; `skills`, `agents` and `hooks` declare resources; each extension adds keys its own skill teaches (`tack extension` lists them). Read [references/tack-yaml.md](references/tack-yaml.md) before writing an entry: paths, overlap, patterns, the leaf rule and the `imports` section Tack writes (never edit it). For a complete source with patterns, dependencies and name clashes, follow [the worked example](references/worked-source.md).

| Kind  | Name                                                                                         |
| ----- | -------------------------------------------------------------------------------------------- |
| skill | Its folder name, which must match `name` in `SKILL.md`; the file also needs a `description`. |
| agent | File name without `.md`, equal to `name` in its frontmatter; it also needs a `description`.  |
| hook  | File name without `.json`; the JSON needs a `description`.                                   |

Names use lowercase letters, digits and single hyphens; a skill `description` is at most 1,024 characters. Two of one kind and name in one source are both quarantined.

A resource may carry Tack metadata in its `metadata.tack` YAML string: `activation`, `user-activation`, `projects` and `dependencies`. `depends-on` in `tack.yaml` is the allow list a dependency on another source needs. Read [references/metadata.md](references/metadata.md) before writing either.

## Create and register a source

1. Look inside the folder, then ask the person what each folder holds and which ones Tack should serve. `PATH/SKILL.md` makes PATH one skill: offer its parent as a folder of skills, or `tack import add` for a remote repository.
2. Without `tack.yaml`: preview its declaration with `tack source add PATH --config '<json>'` (or `--config -` from standard input), such as `{"name": "skills", "skills": [{"path": "."}]}`, without `version`: Tack writes it. `tack guide tack-yaml` lists every key. Show the preview, ask once, rerun with `--apply` ([declaration creation](references/tack-yaml.md#declaration-creation)).
3. Edit an existing `tack.yaml` by hand, then run `tack source check` from inside the source folder, or with its path or label, until clean. A path needs no state; no authored code runs.
4. With an existing `tack.yaml`, `tack source add /absolute/path` previews the registration: its name, counts and issues. `--apply` registers it, links its default resources in every project and for the user, and sets up state when Tack has none. `--config` on such a source fails with `declaration-exists`. A repository that is a source and a project takes both `source add` and `project add`: register the source from its main clone, never from a worktree.
5. Run `tack catalog --details`, fix every issue and repeat. `doctor` and `status` show health. Deliver with `use-tack`.

To add a folder such as `vendor/skills`, add `- path: vendor/skills` under its kind. Never declare a folder inside or around another declared folder unless the outer entry excludes it (`exclude: ["vendor/**"]`). Then run `tack catalog` and `tack source`, and suggest `sync` only when the catalog is clean.

A moved source keeps its registration: `tack source relocate SOURCE /new/path`. A retired one leaves with `tack source remove SOURCE`, which previews first and never touches its files. Name a source by its folder path, registration ID or label. Register, relocate, remove, `sync` and `pick` only when the operator asks.

## Resolve name clashes

A skill or agent name is unique across the sources, built-in ones included: `source add`, `import add` and `bundle apply` refuse a name another source holds (`resource-name-taken`), and `extension enable` one its built-in skills take. Rename one (folder and `name`); group folders never qualify a name. A clash a later pull or edit brings is the same error everywhere and withholds both default-activated skills until one is renamed, or the operator picks one as `source:kind:name`:

```sh
tack pick include base-skills:skill:lint --project PROJECT
tack pick exclude audit-tools:skill:lint --project PROJECT
```

`doctor` warns `resource-shadowed` when one is the user's and one a project's. See [the worked example](references/worked-source.md#resolve-name-clashes).

## Fix catalog issues

[references/catalog-issues.md](references/catalog-issues.md) gives the fix for each code `catalog` and `source` report, such as `declaration-path-overlap`, `declaration-reaches-source` and `resource-boundary-violation`, and the rules for bundle-provided sources. Read it before fixing an issue.
