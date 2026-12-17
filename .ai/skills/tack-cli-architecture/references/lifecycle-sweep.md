# Lifecycle sweep

Run this sweep when you add a resource kind, or a write surface: a file, folder or record Tack did not write before. Run it on the design, before the code, and again on the finished change.

For every row, answer one question: **after this command, what that Tack wrote stays on disk or keeps running, and where does its preview say so?** Something stays on purpose or by mistake. When it stays on purpose, the preview names it and Tack keeps the record that lets a later command find it. A record forgotten while its content stays is a bug: nothing can remove that content afterwards.

| Command | Check in particular |
| --- | --- |
| `tack sync` | A resource no longer selected or gone from its source, and content changed outside Tack. |
| `tack sync` limited by `--source`, `--adapter` or `--no-adapters` | What lies outside the limit stays, with its records. |
| `tack sync` on a target with a fixed profile application | Only the retained inventory is planned. |
| `tack state clean`, and with `--pending` | Every record of the target is covered, not only link records. |
| `tack state reset` | The state file goes last. Whatever is still on disk then has no record. |
| Upgrade: a newer Tack on the state an older one wrote | Old records still decode, and content in an old shape or place is still found. |
| `tack source remove` | Every target the source reached. Its folder stays, so anything left behind that points into it or runs from it still works. |
| `tack project remove` | Every root, worktrees included. |
| `tack adapter disable`, then `tack adapter enable` | What another adapter's harness still reads, and whether enabling finds it again without a duplicate. |
| `tack extension disable`, then `tack extension enable` | What stays while the extension is off, and which commands still remove it. |
| `tack profile enable`, then `tack profile disable` | What the next sync removes. |
| `tack profile apply` and `tack bundle apply`, with `--force` too | What the replaced intent had delivered. |
| The end of a fixed profile application | It ends by `tack project remove`, `tack source remove` or `tack state reset`: the bundle's payloads and registered sources count too. A new record that refers to a source is a use in `domain/state/bundle-use.ts`, or the revision it needs is removed. |

Then read `tack --help` and add a row for each other `(now)`, `(plan)` or `(conditional)` command that touches the new records, such as `tack project hooks disable`, `tack project rename`, `tack project refresh` or `tack source relocate`.

## Put the table in the pull request

The PR body carries the table with one line per row: the command, what stays on disk or keeps running, what the preview says, and the guard. The guard is the test that fails when the answer stops being true, named by file. A row the change cannot affect says why in place of a guard. The sweep is done when every row has an answer read from the code or a run, and a guard or that reason.
