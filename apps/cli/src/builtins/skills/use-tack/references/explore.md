# The terminal explorer (for the operator)

`tack explore` is the operator's interactive editor. It fails with `terminal-required` without a terminal or under an agent: agents inspect with `tack catalog` and `tack status` and change picks with `tack pick`. Read this page to explain it to the operator.

## Open the explorer

`tack explore` opens the project that contains the current directory, or else the destination chooser; `--user` or `--project PROJECT` opens that selection. `d` chooses browse only, user selection, project selection or profile editing.

## Keys and rows

In a selection, each row shows whether that destination gets the resource and why (`● default`, `● included`, `● dependency`, `● team/dev` for an enabled profile, `○ excluded`, `○ opt-in`, `✗ blocked`, `locked`), followed by any staged change, such as `● default → include`. `● team/dev +1` means two enabled profiles bring it, and `○ excluded · team/dev` that a pick keeps it out of one. A project row ends with `· via user` when the user scope delivers it. A project a fixed profile owns is read-only: rows show `● member`, `● required` or `○ not a member`. The detail pane groups the state as `user`, `projects` and `profiles`, marks the edited one with `›`, and says where each state comes from.

- `i` includes and `x` excludes; each key toggles, and the detail pane and footer name what it does next. `u` unstages a row and `r` stages the removal of its saved pick.
- `p` lists the declared profiles as `● on` or `○ off`; Enter or space stages the other state.
- On a source or folder row, a key stages every descendant that lacks its value, folded and filtered ones included, and unstages them once all have it; built-ins and resources that cannot take the action are skipped. On a group already saved that way, `i` or `x` resets choices to declarations.
- `c` reviews and previews each staged change, then saves on confirmation. Review and apply read the state and files again: a refused change stays staged.
- In a profile or save-selection destination, `i` and `x` include and exclude members; built-ins stay locked out of membership.
