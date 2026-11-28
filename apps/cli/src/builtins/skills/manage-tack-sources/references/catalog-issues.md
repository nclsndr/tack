# Catalog issues and their fixes

The fix for each issue `catalog` and `source` report. Run `tack catalog --details` and `tack source`
after each fix, and repeat until both are clean.

## Read `source` and `catalog`

Read the text views of `source` and `catalog`; their JSON has no stable schema.

`source` shows a `label` and `maintainers` for every registered source, and for a healthy one its
`declarations`: each entry's kind, `path`, `include` and `exclude` patterns, the number of
`resources` it contributes and its `problems`, each with a reason code. A declaration that finds
nothing shows `0` and is valid. `catalog` lists issues with the exact fix in each message, and with
`--details` each resource carries `declaredPath`, the entry that found it. Read both before changing
anything. `catalog` exits 1 while any issue remains, and `source` stays healthy when a declaration
has problems: read `issues` and every declaration's `problems` before you report success.

## Faults in the file

A fault in the file makes the whole source unhealthy: `declaration-missing`, `declaration-malformed`
(broken YAML, or a key twice in one mapping), `declaration-version-unsupported`, and
`declaration-schema-invalid` for an unknown top-level key such as `kind`, another resource key
beside a `.` entry, or a bad `name`, `maintainers` or `depends-on`. A bad entry is quarantined alone.

## Issues

| Issue                                                                                                | Fix                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `declaration-resources-undeclared`                                                                   | The source has no resource key and a folder named for a resource kind. Add the entries its message names, or an empty list.                                                                                              |
| `declaration-entry-invalid`                                                                          | The entry does not decode: an unknown key, a wrong type, a missing `path`, or patterns on one skill, command or file. Other entries still load.                                                                          |
| `declaration-path-invalid`                                                                           | The `path` is empty, absolute, has a `.` or `..` segment, an empty segment or a backslash, names the source's own `tack.yaml`, or is a `context` entry `.`.                                                              |
| `declaration-path-outside-source`                                                                    | The path resolves outside the source, or to the source folder by another path than `.`. Point it inside, or move the content into the source.                                                                            |
| `declaration-path-missing`                                                                           | Nothing exists at the path. Create it, fix the spelling, or delete the entry.                                                                                                                                            |
| `declaration-path-wrong-type`                                                                        | The path has the wrong type: a folder for `skills` and `docs`, a folder or file for `context`, a folder or `.md` file for `commands`, a `.ts` file for `scripts`.                                                        |
| `declaration-path-overlap`                                                                           | Two skills, commands, context, scripts or docs entries, or a profile publication and one of them, are equal or nested; every one is refused. Add the `exclude` the message names to the outer folder entry, or keep one. |
| `declaration-reaches-source`                                                                         | The path is or lies inside a folder with its own `tack.yaml`, or a walk met one and skipped it. Declare those resources there, add `exclude: ["FOLDER/**"]`, or delete the nested `tack.yaml`.                           |
| `source-is-one-skill`, `declaration-inside-source`                                                   | A source with a skills entry `.` holds `SKILL.md`: register its parent. `source add` refused a `tack.yaml` another source reaches: exclude the folder there first.                                                       |
| `declaration-invalid`                                                                                | A `docs` key that is not a list, or a docs entry with an unknown key or a bad `name`. Fix it as the message says.                                                                                                        |
| `resource-boundary-violation`                                                                        | A file or link inside a declared folder resolves outside it. Declare the real path, or remove the link.                                                                                                                  |
| `skill-name-mismatch`, `skill-name-reserved`, `skill-frontmatter-*`, `skill-metadata-*`, `command-*` | Fix the frontmatter the message names. The skill folder name must equal `name`; `tack-sources` and `tack-user-sources` are reserved for the skills Tack generates.                                                       |
| `source-declares-no-resources`, `source-description-long`, `source-guidance-long`: warnings          | Empty but healthy: add a resource key, `docs`, or an empty list. Keep `description` to 200 characters and the `guidance` bodies to 2,048 bytes together, which the `tack-sources` skill inlines. No exit code changes.   |
| Dependency source undeclared or ambiguous                                                            | Add the label to `depends-on`, or add `source: LABEL` to the edge.                                                                                                                                                       |
| Declared source not registered, or unhealthy                                                         | `tack source add` for it, or remove the label from `depends-on`. An unhealthy one: `tack check` the path the blocker names.                                                                                              |
| `skill-address-duplicate` or `resource-address-duplicate`: one kind and name twice in one source     | Both are quarantined, whichever declarations found them. Rename or delete one. Only the same name in different sources is allowed.                                                                                       |
| Source label reserved or duplicated                                                                  | Change `name`. Two sources with one label cannot qualify a reference until one changes.                                                                                                                                  |

## Bundle-provided sources

Bundle-provided sources are verified retained projections, identified separately from authored
sources and release-owned built-ins. They contribute no ordinary defaults to unrelated contexts;
explicit adoption can copy members into daily selection. Their bytes/mappings are immutable, and
`source-bundle-changed` requires restoring retained integrity or another dedicated context. Do not
relocate a projection or edit it as an authored source. Existing `import add` semantics remain
separate: profile export records current imported bytes/provenance without running import or fetching.
