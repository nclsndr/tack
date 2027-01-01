# Set up and upgrade Tack

Setting up a machine, its extensions, sources and projects, and upgrading Tack. The `use-tack` skill owns the output rules, the executable, state and selectors.

## Set up Tack and its built-in skills

The operator installs Tack with `npm install --global @tackup/cli` (Node 22.23 or later), or with `bun add --global @tackup/cli` and runs it with `bun --bun`. The package manager owns the executable and its upgrades. On first use Tack copies its built-in skills into `~/.tack/builtins/<version>/` (`TACK_BUILTINS_DIR` moves it; `--state-dir` never does), so harness links never point into the package manager's folder. After a sync, Tack removes the copies no link of the state uses, keeping the newest of them for other states; it removes none while a folder that may hold such a link cannot be read. When the copy cannot be made, a command that needs it writes nothing, exits 3 with `builtin-copy-failed` and names the folder: ask the operator to make it writable or to set `TACK_BUILTINS_DIR` to another one. `tack --version` and `tack --help` still work. To try an edit of the built-in skills or of a guide, set `TACK_BUILTINS_DIR` to a folder of its own, run `tack guide` once to make the copy, then edit the copy.

Tack ships `use-tack`, `manage-tack-sources`, `author-tack-profiles` and `prepare-tack-checkout` through a built-in source, visible in `source` and `catalog` without registration; an extension ships its skills through a built-in source of its own while it is on. Built-in skills are locked: `pick` refuses them with `builtin-skill-locked` and `tack explore` locks them. They are always delivered at user scope, once per user into the user skill directory of every enabled adapter, such as `~/.claude/skills`, and cannot be opted out. After an upgrade, `tack init` relinks them to the new version.

Set up a machine. `init` writes at once and has no `--apply`. Name the adapters of the agent harnesses the operator uses; plain `init` is the fallback that detects them:

```sh
tack init --adapter claude --adapter cursor # these adapters, and no detection
tack init # no --adapter: on a first setup, those of the agent harnesses whose home exists
```

`init` creates the state and its `.env` when absent (a state this release cannot read fails it before anything is planned), enables agent harness adapters, never disabling one, then applies the plan of `sync --user`, which on a new machine links the built-in skills. With `--adapter` it enables exactly the adapters named. Without it, it looks for each agent harness's home (`claude` from `~/.claude`, `cline` from `~/.cline` or `~/Documents/Cline`, `codex` from `~/.codex` or `~/.agents`, `copilot` from `~/.copilot`, `cursor` from `~/.cursor`, `gemini` from `~/.gemini`, `opencode` from `~/.config/opencode`, `pi` from `~/.pi`) and enables what it finds only while no adapter is enabled, so a rerun never undoes `adapter disable`: later it lists them as `not enabled` with `harness-found-not-enabled`, and Next names `tack adapter enable ADAPTER...`. It lists the hand-made entries in the enabled adapters' user folders for skills and agents and leaves them untouched; one at a built-in's path is a `foreign-destination` conflict. On a set-up machine it writes nothing, so rerun it after every upgrade. It never touches sources, projects or picks. A first `init` names `tack guide onboarding` under Next. With no agent harness home found and no `--adapter`, it sets up the state only and is partial with `harness-home-not-found`. Its JSON is stable: `plan` is an `init-plan` (`state`, `stateDirectory`, `adapters`, `user`, the `sync-plan` of `sync --user`, `handMade` and `extensionsNeeded`) and `applied` an `init-application` (`state`, `adaptersEnabled`, `user`, `extensionsNeeded`).

`tack guide` lists the guides of the running Tack, and `tack guide TOPIC` prints one: `onboarding`, `agent-instructions`, `day-two`, `tack-yaml` or `tack-yaml-schema`. A long guide comes in parts (`onboarding-2` after `onboarding`), each ending with the command for the next. It creates no state, so it works before `init`; an unknown topic fails with `guide-topic-unknown`. `--help`, `--version` and `doctor` also work before setup. `--help` and `--version` write nothing; `guide` and `doctor` write only the copy of the built-in skills, on first use.

## Extensions

`tack extension` lists the extensions, such as `docs` and `scripts`: which are on, the package each needs, the registered sources that need it, and its commands and skills. `tack extension enable ID...` switches them on together or not at all and links their built-in skills at once; a link it cannot make warns with `extension-skill-not-linked`, and the same command retries. On an npm or Bun install it refuses with `extension-package-missing` or `extension-package-version-mismatch` until the package is installed beside Tack, and names that install command; for a pnpm or Volta global install, the refusal names the manager in `details.installer` and the npm command that installs Tack and the package together. `tack extension disable ID...` unlinks their skills and switches them off, keeping their other links and data; a link it cannot remove leaves it on with `extension-skill-not-unlinked`.

When a registered source declares what an off extension handles, `sync`, `status`, `profile enable`, `profile apply` and `doctor` warn with `extension-needed`, `source check`, `source add` and `catalog` print it as info, and `init` lists it under `extensionsNeeded`. Ask the operator before turning one on; `init` never does. While an extension is off, its commands and flags fail with `extension-disabled` and name `tack extension enable ID`. Without state, none is on.

## Set up sources and projects

```sh
tack source check /absolute/path/to/source  # check it before it is registered
tack source add /absolute/path/to/source  # preview a source that has tack.yaml
tack source add /absolute/path/to/source --apply  # register and link it
tack source add /absolute/path/to/skills --config '{"name": "skills", "skills": [{"path": "."}]}'  # preview its tack.yaml
tack project add PROJECT --repository-cwd /absolute/path/to/repository  # preview the project and its links
tack project add PROJECT --repository-cwd /absolute/path/to/repository --apply  # register and link it
tack catalog --details
```

`manage-tack-sources` owns authoring a source and its `tack.yaml`. `source add` previews the source's check and the links its `--apply` makes after registering, as `tack sync --all --source SOURCE` plans them; it changes no other source's links. A skill or agent name that another source holds is refused with `resource-name-taken` before anything is written, and the source is not registered: rename one of the two first. With no adapter enabled it links nothing, and warns `no-adapters-enabled` when a project or the user selects a resource; `--apply` still registers. On a source registered already, `--apply` delivers what is missing.

`tack state init` creates state and an operator-owned `.env` without overwriting files. Without state, the first registration initializes the default state and enables the adapters of the agent harnesses found, with a `state-initialized` note; run `tack init` to link the built-in skills too.

Projects are Git repositories: registration records the repository and its reachable non-bare worktrees. `project add` previews the anchor and roots, the hand-made entries in the agent harnesses' project folders of every worktree, and under Delivery the links, docs mounts and hook entries its `--apply` makes, as `tack sync --project PROJECT` plans them. `--apply` registers, then syncs; with no adapter enabled and a resource selected, it is partial with `no-adapters-enabled` and the project stays registered. `project refresh` lists the hand-made entries for the worktrees it adds; neither touches them.

`tack adapter enable claude codex cursor` previews adding adapters and linking them on every target; `--apply` enables, then links. Use `adapter disable` to remove an adapter and its managed links, except those in a folder another enabled adapter's agent harness reads, which stay.

Move a registered source with `tack source relocate SOURCE /absolute/path/to/new/location`: it keeps its registration identity. Reconcile affected links afterward with the `tack sync --all` its Next names: links into the old folder, hook entries that name it, and a guidance skill under an old label stay until then, and such a hook fails meanwhile.

Rename a project with `tack project rename PROJECT NEW_NAME`, never by removing and adding it again, which drops its picks and settings. The preview shows the new name, the extension folders that move, such as its docs reviews, and the sync its `--apply` runs; `--apply` keeps its roots, picks, profiles, docs settings and the links Tack made, then syncs it under the new name. `--project` takes the new name from then on. It refuses a name another project has (`project-name-taken`) and a folder the new name already holds (`project-folder-taken`), changing nothing.

Retire a source with `tack source remove SOURCE` (a source whose directory is gone has no label: use its ID or folder) or a project with `tack project remove PROJECT`, only when the operator asks. Both preview the links, picks, enabled profiles and fixed profile applications that go; the source preview also names other sources' profiles left incomplete and the sources whose `depends-on` still names it. `--apply` removes them and the registration, never the source directory or the worktrees. A source removal also removes every link of its guidance skill and the excludes of it, even when the source no longer reads as it did at its last sync (folder gone, `tack.yaml` broken, label renamed, guidance deleted): each sync records the source of each guidance skill. It keeps an exclude whose source it cannot tell, which its preview names. `tack-user-resources`, when linked for the user, still lists the source until the `tack sync --user` its Next names, a source Tack can no longer read included. Built-in and bundle-provided sources cannot be removed.

## Upgrade Tack

```sh
tack upgrade
```

Tack never upgrades itself. `upgrade` is a read-only report: the running version, how Tack was installed (`npm`, `bun` or `source`) and the command that upgrades it, such as `npm install --global @tackup/cli@latest`, with the payload package of each extension that is on; a source checkout upgrades by pulling. Running the command is the operator's decision. Afterwards, `tack init` relinks the built-in skills to the new version.

Run it only when the operator asks, or when a command the task needs is missing and the operator agrees.

## State format

This release reads and writes state format 1 only. `state-format-unsupported` means a newer Tack wrote the state file: `tack upgrade` names the command that installs it. Tack 0.2.0 and older cannot read a state in which this release has linked anything: they report it as `state-corrupt` and suggest moving the file aside. Upgrade Tack on that machine instead, and never reset valid state to make an older release read it.
