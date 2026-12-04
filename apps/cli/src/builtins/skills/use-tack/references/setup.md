# Set up and upgrade Tack

Setting up a machine, its sources and projects, upgrading Tack and running a Tack checkout. The `use-tack` skill owns the output rule, the executable, state and scope.

Replace uppercase arguments with values obtained from inspection. Examples use the installed `tack`; a source run swaps in the form `use-tack` gives. Read the text view; add `--json` only when a program parses a stable payload.

## Set up Tack and its built-in skills

The operator installs Tack with `npm install --global @tackup/cli` (Node 22.23 or later), or with `bun add --global @tackup/cli` and runs it with `bun --bun`. The package manager owns the executable and its upgrades. On first use Tack copies its built-in skills into `~/.tack/builtins/<version>/` (`TACK_BUILTINS_DIR` moves it; `--state-dir` never does), so agent links never point into the package manager's folder. After a sync, Tack removes the other copies in that folder that no link of the state uses, edited or not, keeping the newest of them for other states.

To try an edit of the built-in skills or of the `tack guide` text, set `TACK_BUILTINS_DIR` to a folder of its own, run `tack guide` once to make the copy, then edit the copy: Tack prints and links a complete copy as it is. A source run makes a copy only when the setting is there. Without it, Tack uses the originals again.

Tack ships `use-tack`, `manage-tack-sources`, `author-tack-profiles` and `prepare-tack-checkout` through a built-in source, visible in `source` and `catalog` without registration. An extension ships its skills through a built-in source of its own, in the catalog while the extension is on: `tack extension enable ID` links them at once, and `tack extension disable ID` unlinks them. Built-in skills are locked in `tack explore` for both `--user` and `--project`. `pick include`, `pick exclude` and `pick remove` refuse them with `builtin-skill-locked`. Built-in skills are always delivered at user scope: `sync --user --apply` links each one once per user into the user skill directory of every enabled adapter, such as `~/.claude/skills`. Tack needs them, so they cannot be opted out. After an upgrade, `tack init` relinks them to the new version.

Set up a machine. `init` writes at once and has no `--apply`. Name the agents the operator uses; plain `init` is the fallback that detects them:

```sh
tack init --adapter claude --adapter cursor # these agents, and no detection
tack init # no --adapter: on a first setup, the agents whose home exists
```

`init` plans, then applies, in order: the state and its `.env` when absent (it keeps an existing state, and a state this release cannot read fails it before anything is planned); the adapters to enable, never disabling one; and the plan `sync --user` makes once they are enabled, which on a new machine links the built-in skills. With `--adapter`, it enables exactly the agents named and looks for no other. Without it, it looks for each agent's home (`claude` from `~/.claude`, `cline` from `~/.cline` or `~/Documents/Cline`, `codex` from `~/.codex` or `~/.agents`, `copilot` from `~/.copilot`, `cursor` from `~/.cursor`, `gemini` from `~/.gemini`, `opencode` from `~/.config/opencode`, `pi` from `~/.pi`), and enables the ones it finds only on a first setup: while no adapter is enabled. Once one is, it enables none it finds, so a rerun never undoes `adapter disable`; it lists them as `not enabled` with the info `agent-found-not-enabled`, and Next names `tack adapter enable ADAPTER...`, which previews their links on every target. It also lists, as information, the hand-made entries in the enabled agents' user skill and command folders: files, folders and links Tack has no record of. It leaves them untouched; one at a built-in's path is that link's `foreign-destination` conflict, and everything else still applies. It creates the state when absent, then plans and, under one writer lock, enables the adapters and applies that plan. Its view says what it created, enabled, linked and removed, names each agent it enabled on its own line with the links it made for it, and shows every link action. On a set-up machine it writes nothing and says so, so rerun it after every upgrade. It never touches sources, projects or picks.

A first `init`, the one that creates the state, names `tack guide onboarding` first under Next. With no agent home found and no `--adapter`, `init` sets up the state only and is partial with `agent-home-not-found`; its Next then names `tack init --adapter claude`. Its JSON is stable: `plan` is an `init-plan` with `state` (`create` or `exists`), `adapters` (`enabled`, `toEnable`, `notEnabled`, `detection`, empty under `--adapter`, and `source`), `user` (the `sync-plan` of `sync --user`) and `handMade`; `applied` is an `init-application` with `state` (`created` or `existed`), `adaptersEnabled` and `user` (the `sync-application`). Both are always present.

`tack guide` lists the guides of the running Tack, and `tack guide TOPIC` prints one as it ships: `onboarding`, `agent-instructions` or `day-two`. A guide longer than an agent tool prints whole comes in parts, `onboarding-2` after `onboarding`, and each part ends with the command for the next. It reads no state, needs no setup and writes nothing, so it works before `init`. A topic it does not have fails with `guide-topic-unknown`.

`--help`, `--version` and `doctor` work before Tack is set up and change nothing.

## Set up sources and projects

```sh
tack source check /absolute/path/to/source  # check it before it is registered
tack init # if the machine is not set up
tack source add /absolute/path/to/source  # preview a source that has tack.yaml
tack source add /absolute/path/to/source --apply  # register and link it
tack source add /absolute/path/to/skills --config '{"version": 1, "name": "skills", "skills": [{"path": "."}]}'  # preview its tack.yaml
tack guide tack-yaml  # every key a tack.yaml takes
tack project add PROJECT --repository-cwd /absolute/path/to/repository  # preview the project and its links
tack project add PROJECT --repository-cwd /absolute/path/to/repository --apply  # register and link it
tack catalog --details
```

`source add` previews the source's check and the links its `--apply` makes after registering: the source's default skills and commands in every registered project and for the user, as `tack sync --all --source SOURCE` plans them, with the sources skill of each namespace that lists the source. It changes no other source's links. A name its resource shares with another source's selected resource is a `selection-collision`, which makes it partial, as sync does; the source stays registered. With no agent enabled it links nothing and warns `no-adapters-enabled`: the preview is partial, and `--apply` registers the source, succeeds and names `tack adapter enable` under Next. On a source registered already, `--apply` delivers what is missing.

`tack state init` creates state and an operator-owned `.env` without overwriting existing files, and nothing else; `init` uses it. Without state, the first `source add`, `project add` or other registration initializes the default state and enables the agents found in the home, and its `state-initialized` note names them; run `tack init` to link the built-in skills too. Projects are Git repositories; registration records the repository and its reachable non-bare worktrees. `project add` previews the registration (anchor and roots), lists, as information, the hand-made entries in the enabled agents' project skill and command folders of every worktree, and shows under Delivery the links and docs mounts its `--apply` makes, as `tack sync --project PROJECT` plans them. `--apply` registers the project, then syncs it; with no agent enabled it is partial with `no-adapters-enabled`, as sync is, and the project stays registered. `project refresh` lists the hand-made entries for the worktrees it adds. Both leave them untouched. `tack adapter enable claude codex cursor` previews adding adapters to the enabled list and linking them on every target; `--apply` enables them, then links. It never removes one. Use `adapter disable` to remove an adapter and its managed links.

Extensions add a tool to Tack per machine: `tack extension` lists the extensions, such as `scripts`: which ones are on, the package each needs, the registered sources that need it, and its commands and skills. `tack extension enable ID...` switches them on together or not at all and links their built-in skills at once, changing no other link, also under a fixed user profile; a link it cannot make warns with `extension-skill-not-linked`, and the same command tries again. On an npm or Bun install it refuses with `extension-package-missing` or `extension-package-version-mismatch` until the package it needs is installed beside Tack, and names that install command. A pnpm or Volta global install cannot hold that package: the refusal names the manager in `details.installer`, and the npm command that installs Tack and the package together. `tack extension disable ID...` unlinks their built-in skills, then switches it off at once, and keeps its other links and its data; a link it cannot remove leaves it on with `extension-skill-not-unlinked`. When a registered source declares what an off extension handles, `sync`, `status`, `profile enable`, `profile apply` and doctor warn with `extension-needed`, `source add` and `catalog` print it as info, and `init` lists it under `extensionsNeeded` with the enable command; ask the operator before turning one on, since `init` never does. While an extension is off, `tack --help` and completion leave out its commands, and typing one, or a flag it adds, fails with `extension-disabled` and names `tack extension enable ID`. Without state, none is on. An off extension keeps what it made and leaves it as it is; the skill each extension brings says what it pauses while off.

Move a registered source with `tack source relocate SOURCE /absolute/path/to/new/location`, naming the source by its label, registration ID or the folder it was registered at. This preserves its registration identity. Reconcile affected links afterward.

Retire a source with `tack source remove SOURCE` (its label, registration ID or folder; a source whose directory is gone has no label) and a whole project with `tack project remove PROJECT`. Both preview first. The source preview lists its links everywhere, the picks and enabled profiles that go, the enabled profiles of other sources that stay incomplete, the fixed profile applications it drops or leaves with unresolved members, and the sources whose `depends-on` still names it. The project preview lists its links, picks, enabled profiles and fixed profile application. `--apply` removes them and the registration. Neither touches the source directory or the worktrees. Built-in and bundle-provided sources cannot be removed. Run them only when the operator asks to retire that source or project.

## Upgrade Tack

```sh
tack upgrade
tack upgrade status
```

Tack never upgrades itself. `upgrade` and `upgrade status` are the same read-only report: the running version, how Tack was installed (`npm`, `bun` or `source`) and the command that upgrades it, such as `npm install --global @tackup/cli@latest`, with the payload package of each extension that is on; a source checkout upgrades by pulling. Running the command is the operator's decision. Afterwards, `tack init` relinks the built-in skills to the new version.

Run it only when the operator asks, or when a command the task needs is missing and the operator agrees.

## State format

This release reads and writes state format 1 only, under the envelope key `format`. `state-format-unsupported` means a newer Tack wrote the state file: `tack upgrade` names the command that installs it.

## Run a Tack checkout

Source runs of a Tack checkout (branch, clone, worktree) use `bun run --cwd <checkout> tack ...` with an isolated `TACK_STATE_DIR` or `--state-dir`, so testing Tack itself never touches the installed Tack's state. State defaults to `~/.tack`; `TACK_STATE_DIR` selects another location and a root `--state-dir PATH` wins over it. Keep one state directory throughout a workflow.
