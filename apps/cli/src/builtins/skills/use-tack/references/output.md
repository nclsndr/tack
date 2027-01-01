# JSON output and exit codes

The JSON envelope, which payloads are stable, the exit codes and how to report an internal error.

## JSON output

Use the text view by default. Add `--json` after `tack` when you need exact state fields (selection, link state, plan actions) or the task asks for a structured answer. It prints the version 1 envelope: `status`, `classification`, `diagnostics`, `next` (the commands the text view lists, each with the `--state-dir` you passed), `plan`, `applied` and `result`. Only `status`, `sync`, `init`, `doctor`, `upgrade` and `--version` carry a stable payload (`--version` is the fixed `kind: "version"` object), and so does a docs command its own skill names. Every other command, including `import`, prints JSON with no schema: never script against its shape. In `status --json`, a healthy link has `_tag: "matching"`; every other `_tag` needs attention, and `expected-absent` means a link is expected and missing. `--format` is gone and `TACK_FORMAT` has no effect.

## Exit codes and internal errors

Exit codes are `0` for success, `1` for partial or domain failure, `2` for invalid invocation or configuration, `3` for persistence or internal failure, and `130` for interruption. A nonzero exit does not prove that nothing changed.

An `internal-error` hides its cause. Its next step reruns the command with `TACK_DEBUG=1`, which writes the full cause to standard error: put that text in the bug report.
