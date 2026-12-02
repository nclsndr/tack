# JSON output and exit codes

The JSON envelope, which payloads are stable, the exit codes and how to report an internal error.

Replace uppercase arguments with values obtained from inspection. Examples use the installed `tack`; a source run swaps in the form `use-tack` gives. Read the text view; add `--json` only when a program parses a stable payload.

## JSON output

Use the text view by default. Add `--json` after `tack` when you need exact state fields (selection, link state, plan actions) or the task asks for a structured answer. It prints the version 1 envelope: `status`, `classification`, `diagnostics`, `next` (the commands the text view lists), `plan`, `applied` and `result`. Only `status`, `sync`, `init`, `doctor`, `upgrade` (with `upgrade status`) and `--version` carry a stable payload (`--version` is the fixed `kind: "version"` object), and so does a docs command its own skill names. Every other command, including `import`, prints JSON with no schema: never script against its shape. In `status --json`, a healthy link has `_tag: "matching"`; every other `_tag` needs attention, and `expected-absent` means a link is expected and missing. `--format` is gone and `TACK_FORMAT` has no effect.

## Exit codes and internal errors

Exit codes are `0` for success, `1` for partial or domain failure, `2` for invalid invocation or configuration, `3` for persistence or internal failure, and `130` for interruption. Do not treat a nonzero exit as evidence that no changes occurred.

An `internal-error` hides its cause. Its next step reruns the same command with `TACK_DEBUG=1` before it, which writes the full cause and the failing use case to standard error. Put that text in the bug report; the command's output does not change.
