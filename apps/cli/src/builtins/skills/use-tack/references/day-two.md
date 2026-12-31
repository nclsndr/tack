# After setup: projects, sources and adapters

Show the previews of a change together and wait for the person's yes before `--apply` (worker mode: your instructions are the approval). Name every command that writes at once before you run it.

## A new project

From inside the repository, `tack project add NAME` previews the registration and its links; after the yes, `--apply` registers and links it. Report the hand-made entries it lists; they stay in place. Offer the Tack section of the project's agent instructions: run `tack guide agent-instructions` and follow it. Ask whether the links are committed or ignored. Tack writes no ignore file: to ignore them, add each line `tack status --project NAME --details` prints under "For .gitignore in project NAME" that the project's `.gitignore` lacks, and never rewrite its other lines.

## A new worktree or clone

Follow the `prepare-tack-checkout` skill. Without it, from the new worktree: `tack project refresh --apply`, then `tack sync` and `tack sync --apply`. A clone is a separate repository: register and link it with `tack project add NAME` and `--apply`, under a new name.

## A new source

Declare it with the `manage-tack-sources` skill. `tack source add PATH` previews the registration and its links: the source's default skills in every project and for the user, and no other source's pending change. After the yes, `--apply` registers and links them.

## A new skill in a registered source

Write it in a declared skills folder and run `tack source check SOURCE` (bare: the source of the current folder). Then `tack sync --all --source SOURCE` plans only that source's links; `--apply` after the yes. An edit to an existing skill needs no sync: the links point at the source. A project that ignores its links needs a line per new link: after the sync, `status` warns `link-not-ignored`; add the lines `tack status --project NAME --details` prints that its `.gitignore` lacks.

## A skill everywhere

`tack pick include SOURCE:KIND:NAME --user` (writes at once), then `tack sync --user` and `--apply`. A project that also selects the skill keeps no link of its own: its sync preview shows `skip … linked for the user` and removes a link the project already had.

## Turn a hook on or off

A hook runs a program on its own each time its event happens. Before you pick one, read its file in the source and tell the person which command runs on which event; `${TACK_HOOK_DIR}` in a command is the folder of that file, so read the program it names there too. Then `tack pick include SOURCE:hook:NAME --project PROJECT` (or `--user`; it writes at once), and `tack sync` for the same scope: report the files under `Hook entries` and any harness that skips the hook; `--apply` after the yes. Only Claude Code and Codex take hooks, and the person must trust a new or changed one in Codex's `/hooks`. Off: `tack pick remove` of the same reference, or `pick exclude` for one that is on by default, then the same sync.

## Turn a profile on or off

`tack profile` lists the profiles. `tack profile enable SOURCE:PROFILE --project PROJECT` (or `--user`) and `tack profile disable` write at once and change no pick: name the command and get the yes first. Then `tack sync --project PROJECT` previews; `--apply` after the yes. Report the members that join or leave, the ones the person's excludes keep out, and the way back: the other command and a sync, which returns exactly to their own picks and defaults. Never copy members into picks to emulate it, and never use `tack profile apply` for it: apply is one-way and erases the project's own selection.

## Turn a project's Codex hooks on or off

Codex reads project hooks only from `.codex/hooks.json`, a file the team may commit, so Tack writes none there until the person asks. `tack project hooks` shows the setting of each project. `tack project hooks enable codex --project PROJECT` turns it on for one project and `tack project hooks disable codex --project PROJECT` turns it off; both write at once, so name the command and get the yes first. Enabling Codex never does it. Then `tack sync --project PROJECT` previews: report the file, which the preview marks as one the team may commit, and that every teammate who commits it runs the hooks. A hook with `${TACK_HOOK_DIR}` holds a path of this machine, so the preview skips it there: offer a pick with `--user` instead. In a root at the person's home folder that file is their own, so `enable` refuses the project, and once such a root joins it later, the preview skips the project's hooks there. After `disable`, the next sync takes out only the entries Tack wrote there. Claude Code has no such file: its project hooks stay in each person's `.claude/settings.local.json`.

## Turn an adapter on or off

An agent harness adapter is machine-wide: `tack adapter enable ID` and `tack adapter disable ID` change the user target and every project. No setting scopes an adapter to one project.

- Off: `tack adapter disable ID` previews. Before the yes, report its Scope line and per-target counts: the change is machine-wide, reaches the user target (the built-in skills in that agent harness's user folder), and removes only links Tack made. Links in a folder another enabled adapter's agent harness reads stay: report the `Kept` block, such as `codex → app · 2 kept, read by cursor`, and that sync keeps that folder in step until the last of those adapters is off. When only the user target has removals, say no project had links. When it removes agents, say that only `claude` gets them, since a fixed profile's agent may then reach no agent harness. When it says hook entries stay, name the hooks and that they keep running: to take them out, turn them off and sync before you disable. After the yes, `--apply`, then `tack status --all`. Reply with the counts and the way back: `tack adapter enable ID`, then `--apply`.
- On: `tack adapter enable ID` previews the links it creates, one count per target; after the yes, `--apply` enables it, then links. A hand-made entry in the agent harness's folder stays as a `foreign-destination` conflict and the rest links. `tack status --all` then names a `tack pick exclude` for it: offer it with its cost (it unlinks that resource for every harness in the project), or offer to move the hand-made entry and sync again. Run neither without a yes.
- For one project only: write nothing. Say that Tack turns adapters on or off for the whole machine, that the user target's links still reach this project, and that removing this project's links another way does not last: the next sync relinks them. Ask: change it for every project, or keep it? Wait for that answer even though you could run the machine-wide command. Never emulate the scope with `tack state clean` (it removes every agent harness's links in the project), `tack sync --adapter` (it narrows a sync, removes nothing, and refuses a disabled adapter with `adapter-not-enabled`), `tack pick exclude` (it unlinks the resource for every harness) or by deleting links by hand.
