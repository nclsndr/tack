# Select and deliver resources

Selection defaults, picks, `sync` and the adapters that deliver each kind.

Replace uppercase arguments with values obtained from inspection. Examples use the installed
`tack`; a source run swaps in the form `use-tack` gives. Read the text view; add `--json` only
when a program parses a stable payload.

## Catalog and selection defaults

Selection defaults come from resource metadata, which the `manage-tack-sources` skill owns: project activation defaults to `default`, and user
activation to `opt-in` unless a skill sets `user-activation: default`. Context items carry no
metadata and are always opt-in. Removing a choice restores the metadata policy. Dependencies are declared per resource in `metadata.tack.dependencies`; a resource may depend on its own source, and on another source only when its source lists that source's label in `depends-on`. A required
dependency is selected with its requester even when it is opt-in; excluding it blocks the
requester.

`catalog` returns `resources`, `issues` and `complete`; `complete: false` means an issue kept
something out, so an incomplete catalog never proves absence. `catalog --kind KIND` scopes it to
`skill`, `command`, `context`, `script` or `docs`, and `--details` adds each resource's complete
frontmatter and its `declaredPath`, the `tack.yaml` entry that found it. `source` lists each healthy
source's `declarations` with their patterns, resource counts and problems. `source`, `status` and
`doctor` report a healthy source that declares nothing with the warning
`source-declares-no-resources`. A warning changes no exit code. `source` marks a source whose every
declaration has a problem and finds no resource as broken, with the warning `source-loads-nothing`
and a partial outcome. Reading these facts is operating Tack; changing a declaration is
`manage-tack-sources`.

The bare read parents `source`, `project`, `pick`, `adapter`, `docs` and `script history` also
accept `list` and `ls`. `status` and `catalog` do not.

## Select and deliver resources

```sh
tack pick include SKILL --project PROJECT
tack pick include COMMAND --kind command --project PROJECT
tack pick exclude SOURCE:SKILL --user
tack pick --project PROJECT
tack pick remove SKILL --project PROJECT
tack sync --project PROJECT
tack sync --project PROJECT --apply
tack status --project PROJECT
```

A choice reference is `name` or `source:name`; use `--kind` when kinds clash. The same kind and
name in two sources is a name clash, not an error: both resources load, a bare reference to the
name fails and lists the exact command for each candidate. An explicit `pick include SOURCE:NAME`
wins over a same-name skill that is only selected by default, so one include resolves the clash.
If two default-activated skills share a name and neither is included, or both are, neither is
delivered until one is excluded with `pick exclude SOURCE:NAME`. `status` and `sync` both report
that case as a `selection-collision` diagnostic whose message names that command for each candidate,
and a failed reference keeps `--project` or `--user` in every command it suggests.
New picks store the source registration ID, kind, name and decision. Use exactly one of `--project PROJECT` or `--user` for choice mutations. Removing a choice restores
metadata-driven selection, including opt-in user activation when `user-activation` is omitted. Project choices cannot suppress a global skill,
one the user namespace selects and links at user level. `pick exclude --project` refuses such a
resource with `project-exclude-refused` and records nothing; its Next names
`pick exclude SOURCE:NAME --kind KIND --user`, which turns the resource off everywhere.
`tack explore` refuses the same exclude in its preview and before it saves any staged change. An exclude
recorded before the user namespace linked the resource stays, and `sync` and `status` warn about it
with `project-exclude-linked-for-user` and the same Next command. Inspect
`status --user` when that explains unexpected availability.

Every pick stores its source, so there is no pick without one: a bare name that matches several
sources fails and lists the command for each candidate. `pick remove NAME` or `pick remove SOURCE:NAME`
removes a stored pick, with `--kind` when kinds clash.

`pick` returns `{ "kind": "choices", "choices": [...] }`, and `adapter` returns
`{ "kind": "adapters", "enabledAdapters": [...] }`. `pick include`, `pick exclude`, `pick remove` and `adapter enable`
return `choice-change`, `choice-removal` and `adapter-settings` payloads.

`tack sync --project PROJECT` previews without writing.
`sync --include-optional` adds optional dependency edges; it does not select every opt-in
skill; inspect the result with `status --include-optional`. `--adapter ID` (`claude`, `cline`,
`codex`, `copilot`, `cursor`, `gemini`, `opencode` or `pi`) limits reconciliation to that enabled
adapter; repeat it to name several. Sync refuses an adapter that is not enabled with
`adapter-not-enabled` and writes nothing: run `tack adapter enable ID` first, so later syncs keep
its links. `--no-adapters` plans docs mounts only, for a project: it cannot be combined with `--adapter`, `--no-docs` or `--user`.
`--require-capability command-links` blocks every plan unit whose adapter cannot link commands.
With no enabled adapter, sync reports `no-adapters-enabled` and delivers nothing.
A project does not link a skill or command that the same adapter links for the user, so agents in
that project list it once. The plan unit names it in `linkedForUser`, the text preview shows it as
`skip … linked for the user`, and a project link made before is removed with the reason
`linked-for-user`; `status` lists it as undelivered with that reason. The plan decides from the
selection, so removing the user pick links it into the project again on the next project sync.
A project resource of another source with the same name is still linked.
Each sync also writes, in Tack's state, a skill that lists the sources the namespace links: one
`tack-sources` per project, and `tack-user-sources` for the user. For each source with a linked
skill, command or docs, it gives its description, real path, maintainers and the `guidance` of its
`tack.yaml`, so an agent reads it before it reads, uses or edits a linked file. Sync links it like a selected
skill into every enabled adapter and lists it in the plan's `sourcesSkills` with its state: `current`,
`stale` or `missing`. `--apply` rewrites a stale or missing copy before it links it. Never edit it:
the next sync rewrites it. `status` reports a copy that is stale or missing with
`sources-skill-stale`, and its Next is the sync that rewrites it. A source skill with either name is
quarantined with `skill-name-reserved`.
Apply a preview with the flags that made it: `--apply` alone widens a `--no-adapters`, `--no-docs`,
`--adapter` or `--include-optional` preview to everything. The plan's `options` echoes the
`--adapter`, `--require-capability`, `--include-optional` and `--no-docs` it was made with (absent
when none was given), and `resources: null` means `--no-adapters`.

| Adapter    | User skills                 | User commands                         | Project skills     | Project commands                |
| ---------- | --------------------------- | ------------------------------------- | ------------------ | ------------------------------- |
| `claude`   | `~/.claude/skills`          | not delivered                         | `.claude/skills`   | not delivered                   |
| `cline`    | `~/.cline/skills`           | `~/Documents/Cline/Workflows/NAME.md` | `.cline/skills`    | `.clinerules/workflows/NAME.md` |
| `codex`    | `~/.agents/skills`          | not delivered                         | `.agents/skills`   | not delivered                   |
| `copilot`  | `~/.copilot/skills`         | not delivered                         | `.github/skills`   | not delivered                   |
| `cursor`   | `~/.cursor/skills`          | `~/.cursor/commands/NAME.md`          | `.cursor/skills`   | `.cursor/commands/NAME.md`      |
| `gemini`   | `~/.gemini/skills`          | not delivered                         | `.gemini/skills`   | not delivered                   |
| `opencode` | `~/.config/opencode/skills` | `~/.config/opencode/commands/NAME.md` | `.opencode/skills` | `.opencode/commands/NAME.md`    |
| `pi`       | `~/.pi/agent/skills`        | `~/.pi/agent/prompts/NAME.md`         | `.pi/skills`       | `.pi/prompts/NAME.md`           |

`copilot` is GitHub Copilot CLI and `gemini` is Gemini CLI. Project paths are relative to each
project root. Pi calls a command a prompt template and Cline a workflow; Tack links the same
Markdown file and translates nothing, so arguments and frontmatter mean what each agent makes of
them. Cline runs a linked command as `/NAME.md`, extension included. Copilot CLI and Gemini CLI get
no commands: Copilot CLI reads Markdown commands only from Claude Code's `.claude/commands`, and
Gemini CLI reads commands only as TOML files. Tack uses only these standard folders: it ignores
`XDG_CONFIG_HOME` and `OPENCODE_CONFIG_DIR` for OpenCode, `PI_CODING_AGENT_DIR` for Pi,
`COPILOT_HOME` for Copilot CLI, `GEMINI_CLI_HOME` for Gemini CLI and `CLINE_DIR` for Cline. Pi
reads a project's `.pi` folders from the folder it starts in, so start it at the project root, and loads
them only once the project is trusted. Several agents read other agents' folders too: Cursor and OpenCode read
`.claude/skills` and `.agents/skills` (Cursor the first only with its third-party configs setting on); Pi, Gemini CLI and Copilot CLI read `.agents/skills`; Copilot
CLI and Cline also read `.claude/skills`. They list a skill reached through several folders once, though Gemini CLI warns of a conflict when the `codex` and `gemini` adapters both link it; `adapter disable` removes
only that adapter's links. Zed, Goose and Amp read `.agents/skills`, so the `codex` adapter reaches
them. An open session may need a restart, or `/reload` in Pi, to see new links. Context has no delivery adapter yet;
`status` reports such selected resources as undelivered, and the sync text view says which agents a
selected command or context does not reach. Delivering a resource makes it discoverable; agent
loading behavior is separate. `status --project PROJECT --details` also prints the project's
`.gitignore` lines: one per link Tack keeps, from the repository root, without a trailing `/`, and,
when docs are attached, the docs mount folder (`/.tack/` by default) with one.

`sync --no-adapters` plans only docs mounts; `sync --no-docs` plans only resource links.

Choices accept `skill`, `command` and `context`. Every adapter links skills, Cline, Cursor, OpenCode
and Pi also link commands, and context has no delivery adapter yet. Scripts run by reference with
`tack script run`, and docs use the attachment workflow.

## Selectors in detail

A bare `sync`, `status`, `state clean`, `state clean --pending` or `project refresh` selects the
project containing the current directory or `--cwd PATH`, with its active roots and pending removals
(`project refresh` also finds a registered project through the worktree's Git directory). For
`project refresh`, `--all` selects every project only. A bare request names the containing root it
resolved. The `use-tack` skill gives the rules for a request outside a project and for `--all`.
