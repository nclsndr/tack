# Tack

Tack manages source-owned resources for agent harnesses, such as Claude Code, Codex or Cursor,
project documentation, and trusted local programs. Resource identity, selection, delivery, and execution are distinct concepts.

## Language

### Sources and identity

**Operator**:
The person who registers sources and projects, makes local choices, and runs Tack operations, often
through an agent.
_Avoid_: detected user

**Source**:
A directory that contributes the Tack resources its declaration names. A source can contribute
resources of several kinds. It is the only grouping of resources.
_Avoid_: skill source, code source, installation, skill pack

**Source registration**:
The operator's local record identifying one source at its canonical location. Its identity remains
stable when the operator explicitly relocates the source.
_Avoid_: source declaration, resource identity

**Source declaration**:
A versioned document authored within a source. It describes source content independently of the
operator's local registration. The `tack.yaml` at the top of a source is version 1.
It carries a source label, a source description, source guidance, maintainers, source dependencies and
the resource declarations that say where each kind of resource lives, and may also declare profiles
and bundle support. Source, profile, bundle and local-state
formats are independent. Nothing is a resource unless a declaration covers it. Each `tack.yaml`
marks the edge of one source: below a source's root, a folder that holds `tack.yaml` and no
`SKILL.md` belongs to another source, and declarations never merge or inherit across that edge.
_Avoid_: machine configuration, registration, inherited defaults, area declaration

**Source folder entry**:
A resource declaration whose path is `.`: the folder that holds the `tack.yaml` is a folder of
skills, of agents, or of docs. A `tack.yaml` with one declares that one kind, so content of
another kind beside it is its own source.
_Avoid_: collection, flat source, top entry, kind source

**Resource declaration**:
One entry, under one kind, in a source's `tack.yaml`. It names where resources of that kind
are, and it is the only way a resource enters the catalog.
_Avoid_: kind folder, area, convention, mount, root

**Declared path**:
The source-relative path of a resource declaration. It names a declared folder or one resource, and
it resolves inside the source.
_Avoid_: root (a project worktree), location (a remote import location), target

**Declared folder**:
A folder named by a skills, agents or hooks declaration. Tack finds that kind's resources
anywhere inside it, narrowed by the declaration's patterns, except inside a folder of another
source.
_Avoid_: kind folder, root, area, scope

**Include and exclude patterns**:
Glob patterns of a declaration with a declared folder, matched against paths relative to that
folder. They narrow which resources the declaration contributes. A pattern whose last name is plain,
such as `git`, covers that path and everything below it. An exclude pattern always wins over an
include pattern, and none starts with `!`. A folder whose path matches an exclude pattern is not
entered, so an archive folder is excluded with `**/_*/**`.
_Avoid_: filters, ignore list, negated pattern, reader content patterns (those follow the same rules
but choose documents inside one docs resource)

**Group folder**:
A folder inside a declared folder that is not a resource. It organizes resources and never changes a
resource's name or identity.
_Avoid_: namespace, category, nested skill, scope

**Source label**:
The short name by which operators and other sources refer to a source. It is the `name` in the
source's own declaration, which every `tack.yaml` must carry. It never comes from the folder, so
it is the same on every machine. It names a source's folder in docs mount paths, so a mount path is
the same for every teammate. It is never stored in state, picks, reader routes or history. A label
names one source: when several declare it, none of them keeps it, and each has the error
`source-label-clash`. A built-in source holds its label as any source present does. `tack source
add` and `tack source relocate` refuse a name a source present holds (`source-name-taken`), and
`tack extension enable` refuses while a registered
source declares the label of the extension's built-in source.
_Avoid_: source ID, registration ID

**Maintainers**:
A descriptive list of contacts supplied by a source's authors. Tack
shows it. It never affects identity, selection, delivery, dependency resolution or editing.
_Avoid_: editors, reviewers, access list

**Source description**:
A very short sentence in a source's declaration, `description`, that says what the source holds,
so an agent can tell sources apart. Tack shows it in the source's guidance skill and in `tack source --json`.
_Avoid_: summary, about

**Source guidance**:
What a source's authors tell agents about reading, using and editing it, declared as `guidance` in
its `tack.yaml`: a list of entries, each a `when` that says when it applies and a `body` that says
what to do. It can say how to read the source as well as how to change it, such as which parts are
a team's and which are personal. It lives in the declaration, never in an `AGENTS.md` convention,
and Tack inlines it in the source's guidance skill. Like maintainers, it grants and refuses nothing: an agent
reads and follows it.
_Avoid_: rules, policy, contribution guide, source instructions

**Guidance skill**:
The skill Tack generates at each sync, in its state directory, never in a source, for each source
that declares guidance and has a label of its own, in each namespace where an enabled adapter
links a skill or agent of it, or a sync writes one of its selected hooks or the settings file still
holds it, not one that every adapter skips and no file holds, or, for a project, that mounts its docs:
`<label>-guidance-tk`, such as `tack-guidance-tk`. Each sync records the source of each guidance
skill it plans, so `source remove` unlinks it, and drops its excludes, whatever that source reads
since; it keeps an exclude whose source it cannot tell. A source whose `<label>-guidance-tk` passes the 64
characters of a skill name, as a label over 52 characters makes it, gets none, with the warning `source-guidance-name-long`. Its description names the source's skills within a budget, says to
load it before an edit of the source, then gives each `when` of its guidance and the source's
description, so an agent loads it before an edit and when the guidance applies. Its body holds the
source's description, real path, maintainers, docs mounts, every skill and agent and guidance,
then the `tack` commands that tell an agent about any other source. The text it is made of has
limits: a source `description` of 160 characters, a `when` of 120 and all of them 360 as the
description joins them, a `body` of 1,024 bytes and all of them 2,048. Text past one is the
warning `source-guidance-long` at its field; the source stays healthy and keeps its guidance skill,
which inlines every body whole. When its description would pass the 1,024 characters of a skill
description, it leaves out the source description, then cuts the `when` lines, and the warning
`source-guidance-shortened` says which. It is not a resource: no source declares it, no choice selects
it, but it holds its name as a source's skill does: a source skill named like it takes a name, the
error `resource-name-taken`, and no command links anything until that skill is renamed. `status` reports a copy whose text a sync would change as stale.
_Avoid_: source skill, per-source map, sources skill

**User's resources skill**:
The skill Tack generates for the user alone, `tack-user-resources`, once the user links a skill or
agent that is not built in: it lists each of them by what it does, its description whole in the body, with its source's label, folder, maintainers and
guidance skill. It holds no guidance body. Like a guidance skill, it is not a resource, and it
holds its name.
_Avoid_: user sources skill, user map

**Generated skill**:
A skill Tack writes itself rather than links from a source: a guidance skill or the user's
resources skill. Its links carry Tack's generated registration in place of a source's. `sync` and `status`
report every generated skill under `generatedSkills`, and the text view under "Generated skills".
No generated skill maps every source: an agent learns about another source through the `tack` CLI.
_Avoid_: built-in skill, which a built-in source ships; source map, generated map

**Source present**:
A source the state reads: each registered source, and each built-in source while it is on, the
core's always and an extension's while that extension is on. A command that adds, moves or checks
a source stages it among the sources present. A label and a resource name are held among them.
_Avoid_: registered source, when the built-in ones count too

**Taken name**:
A skill or agent name another holds: a resource of the same kind in a source present, or, for a
skill, a generated skill (`tack-user-resources`, or the `<label>-guidance-tk` of a source present
that gets a guidance skill, a built-in one included). It is the error `resource-name-taken`, whose
`details.holder` names the holder. `source add`, `source relocate`, `import add`,
`extension enable` and `bundle apply` refuse a resource that would take a name. A source skill
that takes a generated skill's name would take its place in each harness's skills folder, so the
catalog keeps it out, every read-only command reports it, and every command that links refuses
before it writes anything until that skill is renamed. A clash a later pull or edit brings between
two sources' resources, a name clash, is the same error, which `source check`, `source`, `catalog`,
`status` and `doctor` report while both stay in the catalog.
_Avoid_: reserved name, reserved-name use; collision, which two selected resources needing one
destination name are

**Source dependency**:
A source's declaration that its resources may depend on resources from another named source.
_Avoid_: package dependency, source import

**Provenance**:
The source from which a resource originates, and how that source arrived: `builtin` when Tack
supplies it, `registered` when the operator registered it, and `bundle` when a profile bundle
provided it. `catalog` reports it as `origin`. Provenance is independent of the resource's
selection namespace.
_Avoid_: activation

**Built-in source**:
A declared source shipped and versioned with Tack, available without operator registration.
_Avoid_: mandatory source, user namespace

**Built-in skill**:
A skill contributed by a built-in source, with the same selection rules as other skills. The
built-in source carries `use-tack`, for operating Tack, `manage-tack-sources`, for creating and
maintaining a source, `author-tack-profiles`, for authoring, enabling and applying profiles, and
`prepare-tack-checkout`, for linking a repository's skills at the start of work in a new clone or
worktree. Each extension's built-in source carries its own while the extension is on:
`use-tack-docs` and `write-reader-figures` for docs, and `author-tack-scripts` for scripts. Built-in provenance does not require an agent to
load its instructions. A release-owned skill is a built-in skill everywhere, in code, codes and
text, and never a global skill, even though `sync --user` links it at user level like one.
_Avoid_: mandatory skill, always-loaded skill, global skill

**Kind**:
The category of a resource: skill, agent, hook, script, or docs. Each kind has its own
identity, selection, and delivery rules.
_Avoid_: source

**Resource**:
One source contribution of a supported kind. Its content remains in the source when Tack makes
it available elsewhere.
_Avoid_: copied content, installed package

**Resource identity**:
The source registration, the kind, and the name of one resource. It applies to skills, agents,
hooks, script entrypoints and docs resources alike. The same kind and name in two sources
are two identities. Code and JSON carry it as a resource address.
_Avoid_: qualified name

**Resource address**:
The typed value of one resource identity that code and JSON carry: `sourceRegistrationId`, `kind`
and `name`. A choice stores one as its `address`, and selection and dependency results carry it.
It never holds a source label, so no address exists without its source.
_Avoid_: reference (the text an operator types), qualified name, path

**Resource reference**:
The text an operator or agent types to name one resource. `tack pick` reads only
`source:kind:name`, exactly three parts read by position: the source part is a source
label or a source registration ID, and the kind is `skill`, `agent` or `hook`. Every pick
command Tack prints, each row of `tack pick` and the reference column of `tack catalog` use that
form, and an unhealthy source keeps the name the views show for it. A built-in skill's reference is
printed too, but the skill stays locked. A profile member is the same form with a label for its
source, never a registration ID, and any kind, scripts and docs included. A **Resource dependency**
is the same form too, with a label and the kind `skill` or `agent`. `tack script run`
and the docs commands, whose kind is fixed, read `name` or `source:name`. A reference resolves to
exactly one resource address or fails.
_Avoid_: qualified name, path

**Source target**:
The operand that names one source, read by its spelling before any lookup. A word that holds `/`,
starts with `.` or `~`, or ends in `.yaml`, `.yml`, `.md`, `.mdx` or `.tar.gz` is a path; a source
registration ID names that registration; any other word is a source label, and `label:name` names
a profile or an imported skill the source holds, such as `tools:ci`. A label or an ID reads the registrations,
read-only; a path reads no registration. A one-word label that no registration carries falls back to the
folder of that name in the current folder.
_Avoid_: source selector (a selector chooses the project or the user), source path

**Name clash**:
Two healthy resources of one kind with the same name in different sources. Each skill or agent
name is unique across the sources, built-in ones included, so `source add`, `source relocate`,
`import add` and `extension enable` refuse a name another source holds, with `resource-name-taken`,
and `bundle apply` a bundle whose sources take one, with `profile-bundle-name-taken`. Bundles never
clash with each other: a target holds one fixed application at a time, so revisions of one bundle,
and different bundles in different projects, coexist. Uniqueness holds between ordinary sources,
and between any source and a bundle. A bundle's source holds its names only while its **Bundle
revision** is used; an **Unused bundle revision** holds none. A
clash exists only when a later pull or edit brings one: it is the error `resource-name-taken`, which
`source check`, `source`, `catalog`, `status` and `doctor` report, and renaming one resource, never
a built-in one or one a bundle provided, settles it. `sync` reports no name clash: when both
resources are selected for one destination, it reports their collision, the separate delivery case
where two selected resources need one destination name.
_Avoid_: duplicate, collision

**Bundle revision**:
The sources one applied bundle archive registered, identified by the archive's digest. Applying a
later export of the same profile registers another revision. `bundle apply`, `project remove`,
`state reset` and `state clean --pending` remove each revision nothing refers to any more: its
payload, its registrations and the excludes of its resources. Their previews name each one that goes,
and, with what still refers to it, each one that stays although the command ends a use of it or only
an earlier delivery refers to it.
_Avoid_: version, copy

**Unused bundle revision**:
A bundle revision nothing in Tack's state uses, such as one a later revision superseded, or an
incomplete one an interrupted `bundle apply` left, which the same command finishes. A revision
is used as a whole, through any of its sources; the `tack bundle apply` reference lists the uses.
An exclude is no use. An unused revision holds no name, so another source may take its names;
`profile apply`, `pick include`, `profile enable` and the explorer refuse to put it back into use
while one is taken, with `profile-bundle-name-taken`. It stays on disk until one of the commands above
removes it, and longer while the hook entry of a removed project still refers to it.
_Avoid_: stale, orphaned, superseded (a cause, not the state)

**Twin**:
One side of a name clash, seen from the other: the resource of the same kind and name in another
source. A default twin is one its metadata selects by default. An include or a profile member wins
over a default twin; a required dependency does not, so it collides with one, which `profile check`
warns as `profile-dependency-twin`.
_Avoid_: duplicate, copy

**Catalog**:
The validated view of resources from registered and built-in sources, including quarantine
reasons and source health.
_Avoid_: installed resources, selected resources, directory listing

**Quarantined resource**:
A resource excluded from selection, attachment, or execution because its declaration, contents,
metadata, or identity is invalid or ambiguous.
_Avoid_: unselected resource, ignored resource

**Import**:
An operator-requested copy of one skill folder from a remote location into a declared skills folder
of a source the operator owns, with an import record. After the copy the folder is the operator's
content: they edit it, and Tack delivers it like any skill in that source.
_Avoid_: install, clone, download, vendor, snapshot

**Import provider**:
A named kind of remote location that Tack can import from, such as `github`. It decides how its
locations are written, recognized, compared and fetched, and its name is the prefix of every
canonical location it owns. Each provider is one adapter in one registry.
_Avoid_: host, forge, backend, source (a source is a registered directory), transport (the `https`
or `ssh` the operator typed)

**Provider prefix**:
The `<name>:` at the start of a location, such as `github:`. An operator types it for shorthand
(`github:org/repo`); a URL names its host instead. Bare `org/repo` is refused.
_Avoid_: scheme (reserved for URL schemes), namespace

**Destination source**:
The registered source an import writes into, chosen with `--into`. It is never the built-in source.
_Avoid_: target, store, import source

**Imported skill**:
A skill folder in a destination source that has an import record.
_Avoid_: remote skill, vendored skill, imported source

**Imports section**:
The top-level `imports` key of a destination source's `tack.yaml`, which holds its import records.
Tack owns every byte of it and edits it as text; the rest of the file stays the author's.
_Avoid_: lockfile, manifest, sidecar

**Import record**:
The entry that ties one imported skill folder to its location (`<provider>:<text>`), ref request, resolved
revision, upstream folder and tree ID, and the digest and executable bit of each file as Tack wrote
it.
_Avoid_: lock entry, state record

**Local change**:
Any difference between an imported skill folder now and the files its import record lists: a file
added, removed, or changed in bytes or executable bit.
_Avoid_: drift (used for links), modification, dirty (used for git)

**Upstream change**:
Any difference between the files an import record lists and the upstream folder at the revision
its ref request names now, found by `import check` on request. Tack reports it and never applies it.
_Avoid_: update, drift (used for links), outdated, sync (used for delivery)

### Namespaces and selection

**Namespace**:
The scope that owns an independent set of resource choices: one registered project or the user.
_Avoid_: source, root, command group

**Project**:
A named namespace with one registered Git anchor and one or more registered roots. Its choices
apply across those roots.
_Avoid_: repository path, root, checkout

**Root**:
One registered Git worktree directory belonging to a project. It is a concrete destination and
can be the target of one script run.
_Avoid_: project, source

**Selector**:
The scope requested by a command: bare, `--project NAME`, `--user`, or `--all`. A target is one
resolved destination within that scope.
_Avoid_: target, namespace

**Bare selector**:
No selector flag. The working directory or `--cwd` chooses the project.
_Avoid_: default scope, implicit all

**Containing root**:
The deepest active registered root containing the canonical working directory. Ordinary target
selection uses path containment; `project refresh` also checks the worktree's Git directory.
_Avoid_: current root, authorizing root

**Containing project**:
The project owning the containing root, including all its active roots.
_Avoid_: current repository, current root

**Machine-wide scope**:
Every registered project, the user target, and their pending removals. `--all` selects it for
commands that take a selector; `doctor` takes none and is always machine-wide.
_Avoid_: global, bare scope

**Out-of-scope pending removal**:
A retained cleanup obligation outside the requested selector. `status` and `state clean --pending` report its
count and owners without changing their success classification.
_Avoid_: hidden removal

**User-level target**:
The user namespace and its destination, separate from every project. It also provides the home
context for a user-level script run.
_Avoid_: global project, all projects

**Skill**:
A named directory of agent instructions identified by its skill document. Its directory name and
declared name agree. The directory is a leaf: files below it, including another skill document,
are its content.
_Avoid_: plugin, arbitrary Markdown file

**Agent**:
A resource of kind `agent`: one Markdown file that defines a subagent, which the agent working in
a harness can hand work to, in Claude Code's format, with frontmatter that holds its `name` and
`description`. Its identity is its filename without the extension, and its `name` must equal it.
Tack links it untranslated, so only an adapter with a folder for agents delivers it. Where a sentence
could mean the AI that works in a session, say "agent definition".
_Avoid_: subagent as the kind's name (it is Claude Code's word for what the file defines), persona, mode

**Hook**:
A resource of kind `hook`: one JSON file in Claude Code's plugin hooks format, with a `description`,
a `hooks` object of event names, each with a list of matcher groups, and optional Tack metadata. Its
identity is its filename without the extension. Tack writes its matcher groups untranslated as
settings entries, so only an adapter with a settings file for hooks delivers it, and only when its
harness can run all of it. A hook runs a
program on every matching event without being invoked, so it is opt-in by default. It is not the
general sense of a place where code is called: that is a slot.
_Avoid_: hook script, hook command as the kind's name

**Hook folder**:
The folder that holds a hook's file, which the hook's commands name as `${TACK_HOOK_DIR}` to run a
script beside it. Tack fills its absolute path in when it writes the settings entries, quoted for the
shell that reads it, in the `command` and `args` of a `command` handler only. The path exists on one
machine, so Tack keeps such a hook out of a shared hook file, and the script stays in its source.
_Avoid_: hook directory, hook path

**Activation**:
A skill, agent or hook's default selection policy for one namespace. Project and user
activation are independent, and explicit choices and enabled profiles can override them. Metadata that
sets none leaves the default of the kind: `default`, or `opt-in` for a hook.
_Avoid_: loading, invocation, installed state

**Project compatibility**:
A skill, agent or hook's declared restriction on default selection in project namespaces. An explicit
positive choice or an enabled profile can force selection outside that restriction.
_Avoid_: activation, harness compatibility, run-target applicability

**Choice**:
A persisted include or exclude decision for one exact resource in one namespace. Every choice
records the resource's source registration, kind and name.
_Avoid_: activation, source setting, docs attachment

**Pick**:
The CLI word for a choice. `tack pick` lists the choices of a namespace, `pick include` and
`pick exclude` store one for each reference they name at once, and `pick remove` deletes one for
each. A pick and a choice are the same record.
_Avoid_: install, pin, selection

**Resource dependency**:
An edge from a skill, an agent or a hook to a skill or an agent, written as one `source:kind:name`
reference whose source is a label. It resolves only in the source that label names: the requester's
own, or one the requester's source declares. Every dependency is
required: it extends selection, and one that cannot resolve blocks its requester.
_Avoid_: package dependency, name-only dependency, optional dependency, capability requirement

**Selection**:
The desired resource set for one namespace after activation, compatibility, choices, profile layers
and requested dependency closure have been resolved. A choice decides before a layer, and a layer
before activation. Script entrypoints are run by reference rather than selected.
_Avoid_: delivery, instruction loading, invocation

**Global skill**:
A skill from a source other than the built-in one that the user namespace selects, by its user
activation or an explicit choice, and that Tack links at user level for discovery across projects.
Global availability does not require the agent to load it in every session. A release-owned skill
is a built-in skill, never a global skill.
_Avoid_: built-in skill, always-loaded skill, global (as a noun), global activation (it is user
activation)

**Project skill**:
A skill selected in a registered project's namespace and delivered for discovery in its roots.
_Avoid_: local-only skill

**Delivery**:
The presence of a selected or attached resource at its supported destination. Selection or
attachment alone does not imply delivery, and delivery does not imply agent instruction loading.
_Avoid_: selection, activation, instruction loading

**Instruction loading**:
An agent's act of bringing a skill's instructions into its working context. Discovery
and delivery make instructions available without guaranteeing this act.
_Avoid_: installation, activation, script execution

**Invocation**:
A request to use a skill, or to execute a Tack script. Availability and selection alone
do not constitute an invocation.
_Avoid_: activation, delivery

### Harness delivery and maintenance

**Harness**:
An agent harness: the program that runs agents, reads skills and agent definitions from its folders,
and may read hooks from a settings file, such as Claude Code, Codex or Cursor. Tack reaches a harness through the adapter whose
destinations it reads, so one adapter can serve several harnesses: every harness that reads
`.agents/skills` gets what the `codex` adapter links there.
_Avoid_: agent (the AI that works in a session), coding agent, host, client

**Adapter**:
Tack's known mapping between resource kinds and the destinations one harness prefers, which other
harnesses may read too. What it delivers follows from those destinations: a kind it has no
directory or settings file for is not delivered. Enabling an adapter is an operator decision,
independent of installed-harness detection.
_Avoid_: agent adapter, detected harness, harness installation

**Harness setup**:
In public copy, what an operator brings to their harnesses with Tack: skills, agent definitions,
hooks, docs and scripts. It is not all that a harness can be configured with: MCP servers,
permissions and models are outside it. A page that uses it lists the kinds close to it.
_Avoid_: harness config

**Harness kind**:
A kind an adapter delivers into a harness: a skill or agent as a managed link, a hook as
settings entries.
_Avoid_: linkable kind (only the kinds delivered as links)

**Settings file**:
A configuration file a harness reads and rewrites, and its operator edits too, such as Claude
Code's `~/.claude/settings.json`, a project root's `.claude/settings.local.json` or Codex's
`~/.codex/hooks.json`, where an adapter delivers a kind that is not a file of its own. Tack writes a
file a team commits only when it is the shared hook file of a project whose project hooks are on.
_Avoid_: config, settings folder

**Shared hook file**:
A project root's settings file for hooks that its team may commit, such as Codex's `.codex/hooks.json`.
Tack writes a project's hooks for an adapter there only while its project hooks are on, and the sync
preview marks the file. In a root at the operator's home folder the same path is the user's own
settings file, so no project writes there, and an entry a project left there stays until a sync of
the user takes it out. Ownership, drift and `--force` work there as in any
settings file. Claude Code has none Tack writes.
_Avoid_: committed settings, team file

**Project hooks**:
The hooks a project selects, as a harness runs them in that project. For an adapter with a shared hook
file they are on or off: Tack writes them into that file only while they are on. They are off until
the operator turns them on for the named project with `tack project hooks enable`, never because the
adapter is enabled; once they are off again, the next sync takes Tack's entries out.
_Avoid_: shared hooks, sharing a project's hooks

**Settings entry**:
One part of a settings file that Tack wrote for a selected resource, such as one matcher group of a
hook under one event. Tack writes it untranslated, with only the hook folder filled in, and adds no
marker to it. It finds it again
handler by handler: each handler under the same event, in a group of the same matcher, whatever the
layout, the key order or the group that holds it now. A missing matcher, `""` and `"*"` are one
matcher, as Claude Code reads them. Several hooks may record equal handlers: one copy in the file is
enough for all of them, and Tack never removes a copy that the record of a hook that stays claims.
Every other part of the file stays the operator's.
_Avoid_: entry alone (a `tack.yaml`, catalog or journal entry), managed entry, owned key

**Extension**:
One first-party tool that Tack knows when it is built, `docs` or `scripts`, switched on or off per machine with `tack extension enable` and `disable`. While it is off, its commands and flags are absent from help and refused with `extension-disabled`, and a registered source that declares what it handles makes it needed: Tack warns with `extension-needed`. Its state slice stays whatever the switch.
_Avoid_: plugin, tool, feature flag

**Slot**:
One named place where the core calls the contributions of the enabled extensions, such as sync, `tack status`, `tack doctor` or the guidance skills. A slot has one contract in `@tackup/definitions` and one caller in the core.
_Avoid_: extension point, hook

**Contribution**:
What one extension puts in one slot, such as the docs doctor check.
_Avoid_: handler, plugin

**State slice**:
The part of the state document that one extension owns: one machine-wide part and one part on each project record. The core validates it, stores it in canonical order, deletes it with its project or state, and never changes it because the extension is off.
_Avoid_: namespace, plugin state

**Inferred need**:
The fact that a registered, healthy source declares resources of a kind that an off extension owns. Tack derives it from the source declarations at each read, warns with `extension-needed`, and never stores it.
_Avoid_: requirement, dependency

**Payload package**:
The npm package an extension needs at run time and Tack does not carry, such as `@tackup/docs`. It installs beside Tack, at Tack's version, with the package manager that installed Tack; a checkout includes it.
_Avoid_: optional dependency, sidecar

**Payload contract**:
The requests and streams that an extension's code and its payload package's process both implement, each with its schemas and tagged error, declared once in `@tackup/definitions`. Docs has one, `ReaderEngineRpcs`.
_Avoid_: protocol, IPC, API

**Managed link**:
A relative symbolic link with retained evidence that Tack created it for an exact resource and
destination. Removal requires agreement between that evidence and the observed target.
_Avoid_: copied resource, arbitrary symlink, ownership of source content

**Kept link**:
A managed link of a disabled adapter that stays because another enabled adapter's harness reads its
folder, such as a Codex link in `.agents/skills` while Cursor is enabled. The enabled adapters that
read it keep it; sync keeps the folder in step with the picks until the last of them is disabled.
_Avoid_: orphan link, shared link (a link several adapters reach through a directory alias)

**Reconciliation unit**:
One project root or user-level target paired with one enabled adapter, or with a disabled adapter
whose links there an enabled adapter's harness keeps. Each unit is planned and applied
independently.
_Avoid_: whole run, project, script run target

**Source removal**:
The preview-apply operation that retires one source registration. It removes every managed link and
docs mount of the source's resources, then the registration, its picks in every namespace, its docs
attachments and the layers and fixed applications of the profiles it declares. It never touches the source directory.
_Avoid_: unregister, delete source

**Project removal**:
The preview-apply operation that retires one whole project. It removes every managed link and docs
mount in the project's roots, then the project with its picks, docs settings, profile layers
and fixed profile application. A link it cannot remove safely keeps the project in removal until that cleanup settles.
It never touches a worktree.
_Avoid_: unregister, root removal (one worktree leaving through refresh)

**Pending removal**:
A retained cleanup obligation for a managed link, of either delivery kind, that Tack could not safely
remove. It preserves ownership evidence until removal or confirmed absence settles the obligation.
_Avoid_: forgotten link, discarded evidence

**State document**:
The file that holds operator intent, ownership evidence and the recovery journal for one state directory.
_Avoid_: database, config, persisted model

**State format**:
The number that names the state document layout. It is independent of the Tack release version. It
is written under the envelope key `format`, which is the document's first field. Tack reads and
writes one format, 1.
_Avoid_: schema version, state version

**State writer lock**:
The `state.lock` file in a state directory. One Tack process holds it while it writes the state
document and records its process ID there. Another writer fails with `state-busy` and changes
nothing.
_Avoid_: database lock, mutex, lockfile (the imports section)

**Operator intent**:
The selected adapters, extensions, sources, projects, roots, choices, profile layers and docs settings
requested by the operator.
_Avoid_: config, desired state

**Ownership evidence**:
The exact destination, source, adapter and target facts retained when Tack creates a link, and the
settings entries retained when it writes them. These facts authorize removal even after a source or
project is gone.
_Avoid_: link list, installed skills

**Settings entry record**:
The one record of the settings entries Tack wrote for one resource into one settings file, with the
adapter and target that place the file. Tack removes an entry only while the file holds each of its
handlers as recorded; a changed or moved handler is reported as drift and stays. `state clean` and
`state reset` take out the entries of the records they cover, and `project refresh` those of a root
that left its project, before they forget the records; a file they cannot change keeps its records.
Source removal, project removal and `adapter disable` keep the records and their entries, which keep
running, and list them as the hook entries that stay. `status` and `doctor` plan the records of
active targets against their files as a sync would, without writing, and report each conflict and
each pending change (`settings-entry-pending`). They also report the records no sync plans: those of
a root that left its project, whose removal is owed (`settings-entry-owed`), and those of a removed
project or a disabled adapter, as entries left running. An entry that a removed project left in the
user's own hook file is a pending change instead while the adapter is enabled, as a sync of the user
then takes it out. State format 1 keeps these records in the
optional `settingsEntries` collection.
_Avoid_: link record (one per link destination), entry list

**Edited handler**:
A handler in a settings file that is the operator's edit of one Tack recorded and the file no longer
holds: no record holds it, the same sync does not adopt it for another hook, and under the same
event it runs the same command, prompt, URL or MCP tool. A handler that runs anything else may be the operator's own, however much else it shares with
Tack's, so it is never taken for an edited one. `sync --force` replaces
it with the hook's own; a record of a hook no longer selected is retired as `changed` when one is
left, or a removal leaves one, and the warning `settings-entry-left` names it, as it keeps running. Several candidates are
none: Tack cannot tell which.
_Avoid_: counterpart, drifted entry

**Link record**:
The one record for a physical managed-link destination, of either delivery kind, with its stored destination, ownership evidence, its owner when an extension asked for it, and any pending removal.
_Avoid_: managed-link entry, membership

**Delivery kind**:
How a link delivers its resource: `harness`, a harness link that puts a resource in a harness's folders through an adapter, or `mount`, a resource of a kind its owner mounts into a project's folder, such as a docs mount. Both kinds share one way to apply, recover and prove a link. The kind decides only the parent policy (harness links resolve through directory aliases; a mount needs ordinary, unredirected parents), the ownership proof and where the destination comes from. It is not who asked for the link: the owner is. States written before the rename store `agent` for `harness`; Tack still reads them and writes `harness` back. A settings entry is no link and has no delivery kind: its record is a settings entry record.
_Avoid_: link type, engine, adapter

**Owner**:
The extension whose sync asked for a link, stored on its link record and in the recovery journal, such as `docs` on a docs mount. A link without an owner is the core selection's, as every harness link is. The core proves, recovers and removes a link whatever its owner.
_Avoid_: delivery kind, source owner

**Recovery journal**:
The prepared actions of one apply, saved in one checkpoint before its first filesystem change and settled in one checkpoint after its last, so the number of state writes does not grow with the number of links. A later run settles any entry left behind by observing its destination; an entry whose parent its delivery kind refuses stays prepared and blocks only its own destination.
_Avoid_: log, transaction, write-ahead log

### Commands and outcomes

**Command group**:
The first word of a command, which holds the verbs about one kind of object: `source`, `profile`,
`bundle`, `docs` or `script`. Each group checks its own objects, as `source check`, `profile check`
and `bundle check` do. Commands that span every group, such as `sync`, `status` and `doctor`, stay
at the top level.
_Avoid_: namespace (one registered project or the user), noun, subcommand

**Check**:
The read-only authoring loop of one command group: it reads files on disk, never writes, never runs
authored code, and reports file:line findings; errors exit 1. A check whose every target is a path
needs no state, so it runs in CI before any registration; a source check still reads the
registered sources of a state that exists, for their labels, the names of their skills and agents,
and the names of the skills Tack generates for them.
`import check` is not one: it compares imported skills with their upstream online and reports an
upstream change.
_Avoid_: lint, validate, doctor check (the machine-wide health of `doctor`)

**Plan and apply**:
The mutation mode of a command that changes links, writes into a source, removes records, or adds
or removes a delivery scope such as an adapter, such as `sync`, `source add`, `adapter enable`,
`project add` and `project remove`. Both halves of such a pair preview. Without `--apply` it previews
its plan and writes nothing; with `--apply` it applies the plan it made. A command that only records
intent, such as `pick include`, is `immediate` instead. `--help` names each command's
mutation mode: `read-only`, `immediate` (persists at once, such as `pick include`), `preview-apply`,
`execute` (runs a script) or `conditional`. The text help marks each one with a short word in
parentheses, `(read)`, `(now)`, `(plan)`, `(run)` or `(conditional)`, in the legend, the operation
map, the `Mode` line with its meaning, and beside each subcommand of a group.
_Avoid_: dry run, confirmation, force

**Diagnostic**:
One structured finding a command reports beside its result: a stable kebab-case `code`, a message,
a severity (`info`, `warning` or `error`) and optional details. The code, not the message, is the
contract automation relies on.
_Avoid_: error (a diagnostic can be a warning), log line

**Setup warning**:
A diagnostic of severity `warning` about how sources, projects and links are set up, where a
teammate would otherwise lose resources or get someone else's without a word: a shadowed resource,
`projects` metadata no registered project matches, a project root whose `tack.yaml` no source
reads, or a link Git does not ignore. It never changes the classification or the exit
code, names the command or the lines that settle it, and is a doctor check of the same ID.
_Avoid_: partial outcome, error, refusal

**Shadowed resource**:
One of two different resources of one kind and name that the same harness reaches, one through its
user folder and one through a project's folder. Which one the harness uses is its own documented
rule, or undocumented. The same resource in both is not shadowed: the project leaves it to the
user's link.
_Avoid_: duplicate, collision, override

**Partial outcome**:
A command that ran but left something needing attention: healthy parts still complete, the outcome's
status and classification are `partial`, each cause is a diagnostic, and the exit code is 1. It is
not a Tack failure. The classification names the cause class of any outcome and decides its exit
code.
_Avoid_: failure, success with warnings

**Doctor check**:
One read-only observation that `doctor` reports: a stable `id`, an outcome (`ok`, `warning`,
`failed` or `skipped`), a message and, for a problem, the exact next command. Checks cover the whole
machine; a `failed` check makes `doctor` exit 1, a `warning` does not.
_Avoid_: test, repair, lint

**Explorer**:
The interactive terminal window that `tack explore` opens for an operator; agents and
non-interactive callers are refused. It shows the catalog and edits one destination: the user or a
project selection (picks, docs attachments and profile
layers, applied with a sync), a profile file, or a selection
copy saved as a profile. It opens the containing project, else the destination chooser, whose
`Browse only` entry edits nothing. Staged changes are written only after the operator confirms
their review. `tack catalog` is its read-only, scriptable counterpart.
_Avoid_: browser, picker

### Tack releases

**Tack package**:
The npm package `@tackup/cli`, which installs the `tack` executable for Node or Bun. The package
manager that installed it owns its upgrades; Tack never upgrades itself.
_Avoid_: binary, installation, release location

**Tack executable**:
The program called as `tack`: the installed package's bin.
_Avoid_: Tack command, global Tack, CLI binary

**Install kind**:
How the running Tack was installed: `npm`, `bun` or `source` (a checkout). It decides the command
`tack upgrade` names.
_Avoid_: channel, distribution

**Built-in copy**:
One version's built-in source, copied out of the package into `~/.tack/builtins/<version>/`
(`TACK_BUILTINS_DIR`). Managed links to built-in skills resolve there, so clearing the package
manager's folder never breaks them. A source run makes one only when `TACK_BUILTINS_DIR` is set. A
sync removes copies that nothing needs.
_Avoid_: built-in location, release directory

**Release stamp**:
The version plus build metadata for its commit and, when built ahead of `origin/main`, its ahead
count, for example `0.1.0+gfec4c8e.ahead.2`.
_Avoid_: build number, tag

**Release gate**:
The checks a built package must pass in CI.
_Avoid_: CI, smoke test

**Source run**:
Running Tack from a checkout through Bun, for development. It uses `bun run --cwd <checkout> tack`
and isolated state when testing Tack itself; `bun run install:local` installs the checkout as the
global `tack`.
_Avoid_: dev mode, local binary

### Documentation

**Docs resource**:
An explicitly declared, named directory of documents inside a source. It is attached to projects as a
whole directory.
_Avoid_: implicit project docs folder, merged corpus

**Attachment**:
A project's persisted association with one exact docs resource. It applies to the project's roots
without pinning a commit of the source or transferring ownership of the documents.
_Avoid_: resource choice, copied documentation, source registration

**Docs mount**:
The managed link, of the mount delivery kind and owned by docs, that makes one attached docs resource readable in
every active root of a project, at `SOURCE_LABEL/NAME` under the project's docs destination
(`.tack/docs` unless `docs configure --destination` changes it). A source without a label has no
mount path. When a label changes, the next `sync` moves the mount, and removing a source's last mount
removes its emptied folder. `sync` plans and applies it with harness links; `--no-docs` and `--no-adapters` narrow
that.
_Avoid_: docs copy, attachment (the persisted intent)

**Default writing resource**:
The attached docs resource a project selects as its default destination for new documents.
_Avoid_: reader corpus, implicit project folder

**Corpus**:
The saved documents selected from a project's attached docs resources for reading and search. One
load decides what is in it, for the reader, search, `tack docs` and `tack source check`: a document
joins when it can be read and everything it imports can be loaded. Skipped documents and resource
issues leave a corpus explicitly incomplete.
_Avoid_: entire source tree, current working directory, copied documentation

**Document**:
One saved Markdown or MDX file of a docs resource: the source an author or agent writes and checks
with `tack source check`, that a load reads or fails on (`document-load`), and that search cites by
its path. Text about writing, checking, loading or citing the file says document. One document
renders as one page. A state document, a YAML document and a skill document are other things.
_Avoid_: page (for the file), doc, note

**Page**:
What the reader renders from one document, at its route `/docs/SOURCE_ID/NAME/PATH`: its entry in
the navigation, its URL, and the text a person reads, comments on and reviews there. The reader
shows pages built from documents. Text about the reader, a route, a URL or a review says page.
_Avoid_: document (for what the reader shows), view, screen

**Skipped page**:
The page of a document that a load left out of the corpus, alone, because the document does not parse
or imports something the reader cannot load. It keeps its route, where the reader shows the reason,
and it comes back once the cause is fixed. The reason is worked out by each load and never stored.
_Avoid_: missing page, broken page, unavailable page

**Block**:
One top-level part of a document, as its page shows it: a paragraph, a heading, a list or a figure,
with the lines of the files it comes from. Comments, copies and citations name blocks.
_Avoid_: section, node, chunk

**Document metadata**:
What a document's frontmatter gives the reader and search: its title, type, status, tags and layout.
Each value is free text of its author, and the filters list the values found in the corpus. A part
that cannot be read is ignored with a warning, and the document loads without it. The metadata of a
skill, an agent or a hook, which decides its activation, is another thing.
_Avoid_: vocabulary, preset

**Reader settings**:
A docs resource's options for the reader: which files are its documents, its archive folders and its
source modules. They sit inline under `reader` on the docs entry or in a YAML file of the source it
links, and every path they name stays inside the registered source. The reader refuses a docs
resource whose settings break a rule, and `tack source check` refuses the same settings.
_Avoid_: reader configuration, reader config

**Source module**:
A module of a docs resource's own source that supplies the reader's Navigation, layouts or components
for that resource's pages only. Reader settings name it, so one that does not compile is a refused
setting: its whole resource leaves the corpus. A module that a document imports is not one.
_Avoid_: customization, theme, plugin

**Reader session**:
One run of `docs serve` on one project root: its engine process, its URL, the corpus it serves and
the reader cache it holds until it stops.
_Avoid_: server, site

**Revision**:
The name of one state of the corpus a reader session serves. It changes with each saved document,
contributor or resource issue, and with the session's generation, which changes with each session
and with each change of reader settings or kit sources. A block's or a page's content version
changes with its own text only. Content version, revision and generation are the reader's version
names; the build number of a compiled page module stays inside the browser shell.
_Avoid_: page version, source version, reader revision, settings generation

**Reader cache**:
The reader's build cache for one project root, at `cache/reader/<project>-<root hash>` in the state
directory. One reader session holds it at a time and keeps its compiled pages, and each page's
facts in `build/corpus/`, for the next launch; a second session on the same root starts from a
private, cold cache instead. `docs search`, `docs list` and page lookup read those facts without
holding the cache, and never write it. Everything in its `build/` folder is versioned by one key, the digest
of the reader code, which `build/cache.json` names; a session started under another key empties
`build/` first. The modules a session generates sit in its `generated` folder, which it removes
when it stops. `project remove`, `project refresh` and `state clean --pending` remove the caches of
each project they forget, whether the docs extension is on or off. `state reset` removes every cache,
and so does a `state clean --pending` that retries a removal an unfinished reset left. A cache a
session holds stays until that session stops: the command marks it with a `dropped` file, and the
session then removes it. When the session is killed first, the next of these commands that forgets a
project removes it, unless a project registered since owns it.
_Avoid_: theme, project cache

**Review batch**:
What a reader sends from one page to the agent that wrote its document, in one go: comments on the
lines of the document as the page showed them, every question of the page with its answer, and a
note. The reader
saves it as one JSON file in `extensions/docs/reviews/<project>/pending/` in the state directory; it
moves to `received/` once an agent receives it. Saving a review removes the batches received over 30
days ago.
_Avoid_: feedback file, annotation, comment thread

**Review drafts**:
What a reader wrote on one page and has not sent, saved per page in
`extensions/docs/reviews/<project>/drafts/` in the state directory. Sending the review empties them.
_Avoid_: local storage, unsent batch

### Script execution

**Tack script**:
A trusted local async function, defined with `defineScript` from `@tackup/cli`, with declared
arguments and secrets. Tack provides the API at run time, owns its execution and reports its outcome.
_Avoid_: arbitrary TypeScript file, shell command, agent command, Effect program

**Script entrypoint**:
An executable module declared in a source's `tack.yaml` with a name, a path and a
description. Its identity uses the source, the script kind, and the declared name.
_Avoid_: discovered runnable file, package export, every file in a source

**Script API**:
The `defineScript` options, the run context and the outcome codes a script author relies on. The
running Tack provides it, so a script always matches the Tack that runs it.
_Avoid_: installed script package, Effect contract

**Capability requirement**:
A secret name that a script declares it needs for execution. A run gets only the secrets its
script declares. It is separate from the kinds an adapter delivers.
_Avoid_: ambient dependency, hidden service, adapter capability

**Expected failure**:
A domain failure a Tack script reports on purpose with `fail`, as a message and JSON details. A
thrown error, including a command `exec` could not start, is a defect instead.
_Avoid_: defect, interruption, cleanup failure

**Error report**:
What a run outcome says about a defect a Tack script threw, or about a module that could not load:
the message, where it happened, that source line, the script's call frames, and the causes it wraps.
Frames come from the script's own source only; a location in a file outside it, such as a broken
installed package, keeps that file's path. Paths are relative to the source, and secret values are
replaced.
_Avoid_: stack trace, crash dump

**Operator run**:
A supervised attempt to execute one addressed Tack script against exactly one run target,
with local history and a public outcome.
_Avoid_: reconciliation unit, multi-root run

**Run target**:
Exactly one registered project root or the user-level target chosen for an operator run. It
supplies execution context rather than selecting the source or granting access control.
_Avoid_: project as a whole, machine-wide scope, source directory

**Run outcome**:
The structured result of validation, execution, and finalization, retaining success or the
specific failure class.
_Avoid_: exit code, thrown exception, success value alone

**Finalization**:
The cleanup of resources owned by a Tack script run. Its completion, failure, or incompleteness
is reported independently of the program's primary result.
_Avoid_: successful return, process exit, result encoding

**Run history**:
Local evidence of recognized operator run attempts and their recorded outcomes. An incomplete
record identifies an attempt whose terminal state was not durably recorded.
_Avoid_: catalog, general application logs, proof that an interrupted run completed

### Profiles

**Profile**:
A profile a source declares under `profiles:` in its `tack.yaml`, with a `{ name, path }` entry: a
separately versioned, fixed list of resources to include. It references source-owned resources and
adds no resource kind. Each member is a resource reference, `source:kind:name`, whose source part is
a label: the profile's own label names the declaring source. Required closure follows resource
dependency rules.
Authoring or checking a profile changes no state or delivery; where a profile is enabled, the next
sync follows its file. `author-tack-profiles` teaches the file and the checker.
_Avoid_: preset, pack, resource kind, published profile

**Profile layer**:
A declared profile that the operator enabled for one namespace: one project, or the user. Its
members join that namespace's selection at every sync, above the activation defaults and below the
operator's choices. The profile file stays the source's, and disabling the layer removes only its
record. `tack profile enable` and `tack profile disable` change it.
_Avoid_: applied profile (the fixed mode), subscription

**Own selection**:
What a namespace selects without profile layers: its choices and its activation defaults. Disabling
every layer returns to it.
_Avoid_: base selection, daily profile

**Fixed profile application**:
Local, exact membership intent for one completely authorized project or isolated user target. It
keeps its direct and required identities across incomplete delivery. Sync does not follow later
defaults, manifest edits or a changed closure, and ordinary daily selection stays independent of
it. It is one-way: it ends with its project, its declaring source or the state. A profile layer is
the live way to use a profile day to day. Saving a selection as a profile is an explicit, one-time
membership copy.
_Avoid_: subscription, profile sync, choice, layer

**Profile bundle**:
An independently versioned content snapshot with one projection per source, integrity facts for the
current bytes and non-secret setup requirements. Each source it provides becomes a fresh
recipient-local registration backed by retained, verified content, distinct from the original
source and from built-in sources; its resources have `bundle` provenance. Explicit artifact and
source-key bindings resolve members and dependencies; a matching display name or matching bytes
never authorize reuse of an original registration. Its defaults do not enter other contexts
automatically. A bundle carries no sender state or ownership authority and runs no supplied code or
package setup. A bundle revision is one export of a profile among several over time; Tack keeps each
one it applied apart, and does not know that two bundles are revisions of one profile.
Its verbs form the `bundle` command group: `bundle export`, `bundle inspect`, `bundle check` and
`bundle apply`.
_Avoid_: export, archive, backup
