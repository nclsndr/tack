# Select and deliver resources

Selection defaults, picks, profiles on and off, `sync` and the agent harness adapters that deliver each kind.

## Catalog and selection defaults

Selection defaults come from resource metadata, which the `manage-tack-sources` skill owns: project activation defaults to `default`, or `opt-in` for a hook, and user activation to `opt-in` unless a resource sets `user-activation: default`. A required dependency is selected with its requester even when it is opt-in; excluding it blocks the requester.

`catalog` lists resources and issues; an issue can keep something out, so an incomplete catalog never proves absence. `catalog --kind KIND` (`skill`, `agent`, `hook`, `script` or `docs`) scopes it to one kind, and `--details` adds each resource's frontmatter and the `tack.yaml` entry that found it. `source` lists each healthy source's declarations with their patterns, resource counts and problems. A healthy source that declares nothing warns `source-declares-no-resources`; a source whose every declaration has a problem and finds nothing is broken, with `source-loads-nothing`. Reading these is operating Tack; changing a declaration is `manage-tack-sources`.

The bare read parents `source`, `project`, `pick`, `profile`, `adapter`, `extension` and `import` also accept `list`. `status` and `catalog` do not.

## Picks

```sh
tack pick include SOURCE:skill:NAME --project PROJECT
tack pick exclude SOURCE:skill:NAME --user
tack pick include SOURCE:skill:NAME OTHER-SOURCE:agent:NAME --project PROJECT
tack pick --project PROJECT
tack pick remove SOURCE:skill:NAME --project PROJECT
tack sync --project PROJECT
tack sync --project PROJECT --apply
tack status --project PROJECT
```

A choice reference is `source:kind:name`, all three parts required, such as `team:skill:review` or `team:agent:reviewer`: the source is its label or registration ID, and the kind is `skill`, `agent` or `hook`. `tack catalog` prints each resource's reference and `tack pick` lists each pick the same way; copy it. Any other form fails with `resource-reference-invalid`, which names the form and the references it most likely meant, and a source part that names no registered source fails with `source-not-found`. The source `generated` names the skills Tack generates, for an exclude only: `pick exclude generated:skill:LABEL-guidance-tk --project PROJECT` (or `generated:skill:tack-user-resources --user`) turns one off there, which keeps a hand-made folder of that name; `status` and `doctor` offer that command, and `pick remove` of the same reference turns it back on. Use exactly one of `--project PROJECT` or `--user`. `pick include`, `exclude` and `remove` take several references from any sources and change all or none: when one fails, nothing is written and each failure gets its own diagnostic. `--project` and `--user` apply to every reference. Every pick stores its source registration ID, kind, name and decision, and `pick remove SOURCE:KIND:NAME` takes the registration ID of a source that is gone. Removing a choice restores what applies without it: an enabled profile that names the resource, or else the metadata.

Each skill or agent name is unique across the sources: `source add`, `source relocate`, `import add`, `extension enable` and `bundle apply` refuse one another source holds (`resource-name-taken`, `profile-bundle-name-taken` for a bundle). A clash a later `git pull` or edit brings, the same kind and name in two sources, is the same error: `source`, `catalog`, `status`, `doctor` and `source check` of either source report it and exit 1, naming both, until one is renamed or, against a bundle, the registered source is removed. Both still load, and each reference names one of them. An explicit `pick include SOURCE:KIND:NAME` wins over a same-name skill selected only by default. When two default-activated skills share a name and neither or both are included, neither is delivered until one is excluded: `status` and `sync` report a `selection-collision` that names `pick exclude SOURCE:KIND:NAME` for each candidate, or `pick include SOURCE:KIND:NAME` for a candidate that a selected resource requires.

Project choices cannot suppress a global skill, one the user namespace links. `pick exclude --project` refuses it with `project-exclude-refused`, and its Next names `pick exclude SOURCE:KIND:NAME --user`, which turns it off everywhere. An older project exclude of such a resource warns `project-exclude-linked-for-user`. Inspect `status --user` when that explains unexpected availability. For a hook the exclude is saved, but the one picked for the user still runs in the project: exclude it with `--user` to stop it.

`tack status` has a `Listed` line per enabled adapter: the distinct skills and agents it links in the scope that its harness lists to the model, and the characters their descriptions add up to. A harness reads the description of every skill and agent it lists, so these figures show what a selection costs it. A skill with `disable-model-invocation: true` is left out for claude, cursor, opencode and pi, whose harnesses hide it from the model. In JSON they are `descriptions`.

## Profiles on and off

`tack profile` lists the declared profiles by SOURCE:PROFILE, with where each is enabled or applied. `tack profile enable SOURCE:PROFILE --project PROJECT` (or `--user`) turns one on and `tack profile disable` off; both write at once and change no pick, and `tack sync` then previews the links. The `author-tack-profiles` skill owns profile files.

Selection decides in order: an exclude, an include, a member of an enabled profile (whatever its activation or project restriction), then the default. A member wins over a default-activated twin of its name, and an include of a twin wins over the member. A dependency that a member requires does not win: it can collide with a default twin, which an exclude of the twin or an include of the dependency settles. `status` and `sync` name exactly those two picks, never an exclude of the dependency, which would block the member. `profile check` warns about such a dependency as `profile-dependency-twin`; listing it as a member in the profile settles it for every namespace. A user profile never replaces a built-in skill: a member of its name is left out, and enable marks it.

Every sync reads the profile file as it is then, so a `git pull` that edits it reaches the next preview. A profile that does not fully resolve warns `profile-layer-unresolved` in sync and status, naming the `tack profile check` and `tack profile disable` to run; doctor's profiles check fails with it. Members that still resolve stay selected; an unreadable profile brings nothing, and sync removes the links only it brought. Members of two profiles that share a name collide as `selection-collision`. `profile-layer-overridden` notes a member an exclude keeps out. Enable refuses a profile that does not resolve, and enable and disable refuse a fixed target with `profile-fixed-context`. Disable takes the registration ID when the source is gone or unreadable. Enable lists the includes that equal a member, with the `pick remove` for each.

## Sync

`tack sync --project PROJECT` previews without writing. Apply a preview with the flags that made it: `--apply` alone widens an `--adapter`, `--no-docs` or `--source` preview to everything.

- A selected resource brings every resource its dependency edges name, opt-in ones included; an edge that cannot resolve blocks it.
- `--adapter ID` (`claude`, `cline`, `codex`, `copilot`, `cursor`, `gemini`, `opencode` or `pi`), repeatable, limits reconciliation to enabled adapters; the generated skills, which every adapter shares, are still written from every enabled adapter, and only their links are limited. An adapter that is not enabled fails with `adapter-not-enabled`: run `tack adapter enable ID`, whose `--apply` links it on every target.
- `--source SOURCE` plans only that source's links and hook entries, the generated skills of each namespace that has one written from it or holds one of its links, its guidance skill's included, and its warnings; a shared name still collides.
- With no enabled adapter, sync reports `no-adapters-enabled` and delivers nothing.

A project does not link a skill or agent that the same adapter links for the user: the preview shows it as `skip … linked for the user`, a project link made before is removed with the reason `linked-for-user`, and removing the user pick links it into the project again on the next project sync.

A disabled adapter's folder that another enabled adapter's agent harness reads keeps its links, and sync keeps it in step with the picks: its heading reads `codex → app · up to date · kept, read by cursor`. `--adapter cursor` maintains only the kept folders Cursor reads.

Each sync also writes skills in Tack's state. Each linked source that declares `guidance` and has a label of its own gets a guidance skill, `LABEL-guidance-tk`, such as `tack-guidance-tk` for the built-in source, in each namespace that links it: its description names the source's skills (within 300 characters, then `and N more`), asks agents to load it before they create or edit a file of the source, then gives each `when` line and the source's description, uncut (the `tack.yaml` limits keep it within 1,024 characters); its body holds the source's description, real path, maintainers, every skill and agent in `tack.yaml` order, and guidance, then the `tack` commands that tell about any other source. For the user only, once a skill or agent that is not built in is linked for the user, `tack-user-resources` lists each skill and agent linked for the user by what it does, with its source's folder, maintainers and guidance skill. No generated skill maps every source: `tack source --json` gives each one's description and guidance. Each lists only what an enabled adapter delivers there: a source of which only a hook is selected gets its guidance skill where the sync writes that hook for an enabled adapter, not where each one skips it, and an agent no enabled adapter links is not listed. Sync links each into every enabled adapter; `status` reports a stale or missing copy with `generated-skill-stale`, and the doctor `links` check fails on it, until the next sync rewrites it. A generated skill's folder in Tack's state goes with its last link, a pending removal included: removing a source, project or adapter, `state clean`, `extension disable` and `state reset` remove it. Never edit them. A generated skill holds its name as a source's skill does: a source skill with one of these names, or named like the guidance skill of any source present with guidance, a built-in one included, is the error `resource-name-taken`, naming the generated skill as the holder: every command that links fails until it is renamed, and `status`, `doctor`, `catalog`, `source` and `source check` report it and exit 1.

## Adapters and delivery paths

| Adapter    | User skills                 | User agents                | Project skills     | Project agents           |
| ---------- | --------------------------- | -------------------------- | ------------------ | ------------------------ |
| `claude`   | `~/.claude/skills`          | `~/.claude/agents/NAME.md` | `.claude/skills`   | `.claude/agents/NAME.md` |
| `cline`    | `~/.cline/skills`           | not delivered              | `.cline/skills`    | not delivered            |
| `codex`    | `~/.agents/skills`          | not delivered              | `.agents/skills`   | not delivered            |
| `copilot`  | `~/.copilot/skills`         | not delivered              | `.github/skills`   | not delivered            |
| `cursor`   | `~/.cursor/skills`          | not delivered              | `.cursor/skills`   | not delivered            |
| `gemini`   | `~/.gemini/skills`          | not delivered              | `.gemini/skills`   | not delivered            |
| `opencode` | `~/.config/opencode/skills` | not delivered              | `.opencode/skills` | not delivered            |
| `pi`       | `~/.pi/agent/skills`        | not delivered              | `.pi/skills`       | not delivered            |

Project paths are relative to each project root. Only Claude Code gets agents, the `agent` kind, linked as written: the other harnesses read another format or folder, and Tack does not translate. Tack uses only these folders and ignores `XDG_CONFIG_HOME`, `OPENCODE_CONFIG_DIR`, `PI_CODING_AGENT_DIR`, `COPILOT_HOME`, `GEMINI_CLI_HOME`, `CLINE_DIR` and, for hooks, `CODEX_HOME`. Start Pi at the project root; it loads `.pi` only once the project is trusted. Cursor and OpenCode also read `.claude/skills` and `.agents/skills`; Pi, Gemini CLI and Copilot CLI read `.agents/skills`; Copilot CLI and Cline also read `.claude/skills`; Zed, Goose and Amp read `.agents/skills`, so the `codex` adapter reaches them. Gemini CLI warns of a conflict when the `codex` and `gemini` adapters both link a skill. An open session may need a restart, or `/reload` in Pi, to see new links. The sync view says which agent harnesses a selected agent does not reach, and `status` reports it as undelivered there.

### Hooks

Tack does not link a hook: a sync writes its entries into the settings file where the harness reads hooks, beside the operator's own, and the preview lists them under `Hook entries`. Only two adapters take hooks; `status` reports a selected hook as undelivered for the others, with `capability-unsupported`, and for an adapter that skips it, with `hook-skipped`.

- `claude`: `~/.claude/settings.json` for the user and `.claude/settings.local.json` in each project root, never the committed `.claude/settings.json`. Claude Code makes Git ignore the local file when it creates it; when Tack created it, check with `git check-ignore` and offer the `.gitignore` line, as `status` does not print it.
- `codex`: `~/.codex/hooks.json` for the user. In a project, `.codex/hooks.json`, only while that project's hooks are on, as the team may commit that file: `tack project hooks` shows the setting, and `tack guide day-two` how to turn it on. Codex gets a hook only when it runs all of it: the preview shows `skip` with the event, handler type or key Codex does not run. It also skips, in the project file, a hook that names its folder with `${TACK_HOOK_DIR}`, as that path exists on this machine only: pick it with `--user`, which reaches every project; turning the project's hooks on does not help. A project's hooks are skipped too in a root at the operator's home folder, where the file is the operator's own, and in every root while `HOME` is unset or empty. An entry the project wrote in such a file earlier keeps running: the project's preview and `status` list it as `stays` and say what takes it out, `tack sync --user --apply` or setting `HOME`. Codex runs a new or changed hook only once the operator trusts it in its `/hooks` view: say so when someone asks why a hook does not run.

Each namespace writes its own entries: a hook selected for the user and for a project is written in both files. An edit of the hook in its source reaches the harness at the next applied sync, unlike an edit of a linked skill. The `manage-tack-sources` skill owns the hook file, and the hook warnings are in this skill's maintenance reference.

`status --project PROJECT --details` prints the project's `.gitignore` lines: one per link Tack keeps, from the repository root, without a trailing `/`.

## Selectors in detail

A bare `sync`, `status`, `state clean`, `state clean --pending` or `project refresh` selects the project containing the current directory or `--cwd PATH`, with its active roots and pending removals (`project refresh` also finds a registered project through the worktree's Git directory). For `project refresh`, `--all` selects every project only. The `use-tack` skill gives the rules for a request outside a project and for `--all`.
