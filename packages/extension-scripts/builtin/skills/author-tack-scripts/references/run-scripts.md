# Run scripts

Running the scripts a source declares, and their run history.

Scripts is an extension, off until `tack extension enable scripts` turns it on for the machine. While it is off, `script` and `types` fail with `extension-disabled`, and `next` names that command.

Replace uppercase arguments with values obtained from inspection. Examples use the installed `tack`; a source run swaps in the form `use-tack` gives. Read the text view; add `--json` only when a program parses a stable payload.

## Run scripts

```sh
tack catalog --kind script
tack script show report
tack script types SOURCE --apply
tack script run report --project PROJECT -- --name Ada --times 2
tack script run report --project PROJECT --input '{"name":"Ada"}'
tack script history
tack script history show RUN_ID
tack script history clear
tack script history clear --apply
```

A source declares scripts in its `tack.yaml` (see [scripts in sources](scripts-in-sources.md)). A script reference is its declared `name`, qualified with `source:` when ambiguous. A run has exactly one target: `--user`, `--project PROJECT` (one active root only), or the deepest registered root containing the current directory or `--cwd PATH`, which also picks one root of a project with several. `script show` lists the arguments and secrets a script declares; it loads the script but never runs it. Pass arguments after `--`, as `--name value`, `--name=value`, `--flag` or `--no-flag`, repeating a list argument; or pass one JSON object with `--input JSON`, where `--input -` reads standard input (so a file is `--input - < input.json`), never both. Every argument problem is reported at once (`invalid_args`). With none, Tack supplies `{}`. `types` previews, and with `--apply` writes, a source's editor types for its scripts (see [script API](script-api.md#editor-types)). `--timeout SECONDS`, a whole number from 1 to 86400, interrupts the run, and `--quiet` stops mirroring script logs to standard error while the result and history keep them. The source supplies its own dependencies, so only `script run` finds a broken script. Run outcome codes use snake_case, unlike the kebab-case codes of other diagnostics. A run returns a `script-run` payload and `script history` a `run-history` payload. Every run leaves a history record; `script history clear` previews how many records `--apply` deletes. `script history` also accepts `list`.
