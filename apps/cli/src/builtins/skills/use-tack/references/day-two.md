# After setup: projects, sources and agents

Show the previews of a change together and wait for the person's yes before `--apply` (worker mode: your instructions are the approval). Name every command that writes at once before you run it.

## A new project

From inside the repository: `tack project add NAME` previews the registration and the links its `--apply` makes; after the yes, `tack project add NAME --apply` registers the project and links it. Report the hand-made entries `project add` lists; they stay in place. Then offer the Tack section for the project's `AGENTS.md`: run `tack guide agent-instructions` and follow it. Ask whether the links are committed or ignored; Tack never edits `.gitignore`. `tack status --project NAME --details` prints the ignore lines under "For .gitignore in project NAME".

## A new worktree or clone

Follow the `prepare-tack-checkout` skill. Without it, from the new worktree: `tack project refresh --apply`, then `tack sync` and `tack sync --apply`. A clone is a separate repository: register and link it with `tack project add NAME` and `--apply`, under a new name, instead.

## A new source

Declare it with the `manage-tack-sources` skill. `tack source add PATH` previews the registration and what it links: the source's default skills in every project and for the user, and no other source's pending change. After the yes, the same command with `--apply` registers and links them.

## A new skill in a registered source

Write it inside a declared skills folder, run `tack source check SOURCE` (bare, it checks the source of the current folder), then `tack sync --all --source SOURCE`, which plans that source's links only. An edit to an existing skill needs no sync: the links point at the source. A project that ignores its links needs a line for each new link: show the new lines from `tack status --project NAME --details`.

## A skill everywhere

`tack pick include SOURCE:KIND:NAME --user` (writes at once), then `tack sync --user` and `--apply`. A project that also selects the skill keeps no link of its own: its sync preview shows the skill as `skip … linked for the user`, and removes a link the project already had.

## Turn a profile on or off

`tack profile` lists what can be turned on. `tack profile enable SOURCE:PROFILE --project PROJECT` (or `--user`) and `tack profile disable` write at once and change no pick, so name the command and get the yes before you run it. Then `tack sync --project PROJECT` previews the links; after the yes, `--apply`. Report the members that join or leave, the ones the person's excludes keep out, and the way back: the other command and a sync, which returns to exactly their own picks and defaults. Never copy members into picks to emulate it, and never use `tack profile apply` for it: apply is one-way and erases the project's own selection.

## Turn an agent on or off

An adapter is machine-wide: `tack adapter enable ID` and `tack adapter disable ID` change the user target and every project. No setting turns an agent on or off for one project.

- Off for every project: `tack adapter disable ID` previews. Its Scope line, one count per target and the actions are what you report before the yes: the change is machine-wide, it reaches the user target too (the built-in skills in that agent's user folder), and it removes only links Tack made, never hand-made files. When only the user target has removals, say that no project had links. When it removes commands, name the enabled agents that still get commands: `claude`, `codex`, `copilot` and `gemini` get none, so a fixed profile's command can reach no agent afterwards. After the yes, `--apply`, then `tack status --all` as its Next says. Reply with the counts and the way back: `tack adapter enable ID`, then `--apply`.
- On for every project: `tack adapter enable ID` previews the setting and the links it creates on every target, with one count per target; report them, and `--apply` after the yes enables the adapter, then links. A hand-made entry in the agent's folder is kept as a `foreign-destination` conflict and the rest links. `tack status --all` then names a `tack pick exclude` for it: offer it with its cost, since it unlinks that resource for every agent in the project, or offer to move the hand-made entry and sync again. Run neither without a yes.
- On or off for one project only: write nothing. Say that Tack turns an agent on or off for the whole machine, that the user target's links still reach this project, and that removing this project's links another way does not last: the next sync links them again. Then ask: change it for every project, or keep it? Stop for that answer even when you could run the machine-wide command: the request named one project. Never emulate the scope with `tack state clean` (it removes every agent's links in the project), `tack sync --adapter` (it narrows a sync to enabled adapters, removes nothing, and refuses a disabled one with `adapter-not-enabled`), `tack pick exclude` (it unlinks the resource for every agent) or by deleting links by hand.
