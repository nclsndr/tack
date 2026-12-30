# Scripts in a source

The `scripts` key of a source's `tack.yaml`, the rules of its entries and the catalog issues they raise. The `manage-tack-sources` rules hold here. Tack checks the `scripts` key whether the scripts extension is on or off.

## The entry

A source may declare `scripts` alone. Each entry has `name`, `path` to one `.ts` file and a non-empty `description`, and takes no patterns: `include` or `exclude` is an unknown key, and the entry is quarantined with `declaration-entry-invalid`. Names use lowercase letters, digits and single hyphens; a script's reference is its declared `name`, not its file name, qualified with `source:` when ambiguous. Two scripts with one name in one source are both quarantined.

The module default-exports a `defineScript` definition imported from `@tackup/cli`, which the running Tack provides: never install it. Read [script API](script-api.md) before writing one. `catalog` never imports or runs a script, so only `script show` and `script run` find one that does not load. Scripts are run by reference, never selected or linked.

## Paths and overlap

After symlinks, the path must be a `.ts` file inside the source; another type is refused with `declaration-path-wrong-type`.

A script entry is a file entry, so it overlaps a folder entry that holds its file, and every overlapping entry is quarantined with `declaration-path-overlap`. An `exclude` of the script's file on the folder entry ends the overlap: an `agents` entry `tools` with `exclude: ["run.ts"]` beside a script `tools/run.ts`. An `include` does not. The finding names the exclude to add. A profile file on the script's path overlaps it too.

## A worked source

In the `quality-tools` source of the `manage-tack-sources` worked example, add `tools/report.ts` and declare it:

```yaml
version: 1
name: quality-tools
skills:
  - path: skills
scripts:
  - name: report
    path: tools/report.ts
    description: Summarize the current project's checks.
```

`tack source add PATH --config` takes the same entry as JSON:

```json
{
  "name": "personal",
  "skills": [{ "path": "personal/skills", "exclude": ["**/_*/**"] }],
  "scripts": [{ "name": "report", "path": "tools/report.ts", "description": "Weekly report" }]
}
```

## Catalog issues

| Issue                         | Fix                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `declaration-entry-invalid`   | The entry does not decode: an unknown key such as `include`, a missing `name`, `path` or `description`, or a bad `name`. |
| `declaration-path-wrong-type` | The path is not a `.ts` file. Point it at the module.                                                                    |
| `declaration-path-overlap`    | A folder entry holds the script's file. Add the `exclude` the message names to the folder entry, or move the script.     |
| `extension-needed`            | The source declares scripts while the extension is off. Ask the operator before `tack extension enable scripts`.         |

Run `tack source check SOURCE` after each fix, and `tack catalog --kind script` to see the scripts a registered source contributes.
