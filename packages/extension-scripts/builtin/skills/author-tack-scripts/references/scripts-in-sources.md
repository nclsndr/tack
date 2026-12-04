# Scripts in a source

The `scripts` key of a source's `tack.yaml`, the rules of its entries and the catalog issues they raise. Every rule of the `manage-tack-sources` skill holds here. Tack checks the `scripts` key whether the scripts extension is on or off.

## The entry

A source may declare only what it holds, such as `scripts` alone. `scripts` entries have `name`, `path` to one `.ts` file and a non-empty `description`, and take no patterns: `include` or `exclude` on a script entry is an unknown key, and the entry is quarantined with `declaration-entry-invalid`.

Script names use lowercase letters, digits and single hyphens. A script's reference is its declared `name`, not its file name, qualified with `source:` when ambiguous. Two scripts with one name in one source are both quarantined, as for any kind.

The module default-exports a `defineScript` definition imported from `@tackup/cli`, which the running Tack provides: never install it. Read [script API](script-api.md) before writing one. A source needs a `package.json` only for packages its scripts import; Tack never installs them, and `catalog` never imports or executes a script, so only `script run` finds a broken one. Scripts are run by reference, never selected or linked.

## Paths and overlap

After symlinks, the path must be a `.ts` file inside the source; another type is refused with `declaration-path-wrong-type`. Every other path rule of `manage-tack-sources` holds.

A script entry is a file entry, so it overlaps a folder entry that holds its file, and every overlapping entry is quarantined with `declaration-path-overlap`. An `exclude` on the outer folder entry that prunes the script's file ends the overlap, because its walk never reaches that path: `context` `tools` with `exclude: ["run.ts"]` beside a script `tools/run.ts`. An `include` does not, since the walk still enters every folder. The finding names that exclude. A profile publication on the script's file overlaps it too.

## A worked source

In the `quality-tools` source of the `manage-tack-sources` worked example, add `tools/report.ts` and declare it beside the other keys:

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

The script's reference is `report`, from its declared name, and its module must default-export a `defineScript` definition imported from `@tackup/cli`, which Tack provides at run time.

For a source without `tack.yaml`, `tack source add PATH --config` takes the same entry as JSON. For a source with skills under `personal/skills` minus archived folders and a report script, pass this declaration, on one line or through `--config -`:

```json
{
  "version": 1,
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
