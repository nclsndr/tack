# The terminal explorer (for the operator)

`tack explore` is the operator's interactive editor. Agents cannot run it: this page is for explaining it to the operator.

Replace uppercase arguments with values obtained from inspection. Examples use the installed `tack`; a source run swaps in the form `use-tack` gives. Read the text view; add `--json` only when a program parses a stable payload.

## Open the explorer

`tack explore` is the operator's interactive editor and fails with `terminal-required` without a terminal or under an agent. Inspect resources and health with `tack catalog` and `tack status`, and change picks with `tack pick`; `tack catalog` only reports. In `tack explore`, `d` chooses browse only, user selection, project selection or profile editing inside the window.

## Keys and rows

`tack explore` opens the project that contains the current directory, or else the destination chooser; `--user` or `--project PROJECT` opens that selection. In a selection, each row shows whether that destination gets the resource and why (`● default`, `● included`, `● dependency`, `○ excluded`, `○ opt-in`, `✗ blocked`, `locked`), and a staged change follows it, such as `● default → include`. A project row ends with `· via user` when the user scope delivers it; agents in every project load user resources. A project that a fixed profile owns is read-only: rows show `● member`, `● required` or `○ not a member`, and staging keys point to the profile. The detail pane groups the state as `user`, `projects` and `profiles`, marks the edited one with `›`, and says where each state comes from. `i` includes a choice, `x` excludes it and `a` attaches or detaches docs. Each key toggles: the key that staged a change unstages it, and the detail pane and footer name what each key does next. `u` unstages a row and `r` stages the removal of its saved pick so the source default applies again. Source and folder rows stage every descendant: the key stages the descendants that lack its value, and once all have it the same key unstages them. On a group already saved that way, `i` or `x` resets choices to declarations and `a` detaches docs. Folded and filtered-out descendants are included; built-ins and resources that cannot take the action are skipped. Counts show all/some/none using staged values. `c` previews each child's change before confirmation writes. In a profile or save-selection destination, `i` includes members and `x` excludes them with the same toggles; built-ins stay locked out of membership.
