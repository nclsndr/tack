# The source `tack.yaml` in detail

A source declaration is version 1, the only version Tack reads. Beside resource keys it accepts `profiles`, a list of `{ name, path }` profile declarations, and `bundle-support`, the support files and setup prerequisites of resources a bundle carries: the `author-tack-profiles` skill owns both. A broken profile leaves unrelated resources available. The path `.` names the folder that holds the `tack.yaml` itself.

**The label.** `name` is the label operators and other sources write, as in `quality-tools:skill:review`: up to 64 lowercase letters, digits and single hyphens. Every `tack.yaml` declares it: the label never comes from the folder. The built-in sources hold `tack`, and `tack-docs` or `tack-scripts` while their extension is on, as any source holds its label. A registration-ID-shaped value is rejected, and when two sources declare one label, neither has it until one changes. Picks store IDs, never labels.

**Resource keys.** Every key but `version` and `name` is optional, so a source may declare only what it holds, such as `agents` alone. Each resource key is a list and may be empty: `skills: []`. A kind with no entries has no resources, whatever folders exist, so name every folder that holds resources. Group folders, the folders between a declared folder and a resource, organize a source and never change a name. `skills`, `agents` and `hooks` entries have a `path` to a folder or one resource, `.` for the source folder, and optional `include` and `exclude` globs that need a folder. A key an extension adds takes entries of its own shape, which that extension's skill gives. Add `exclude` patterns only for what must stay out, such as archives: `exclude: ["**/_*/**"]`.

## The source folder

```yaml
version: 1
name: review-skills
skills:
  - path: .
```

- A `skills` entry `.`: the source folder is a folder of skills. Its walk finds each folder below it that holds `SKILL.md`, as for any skills folder.
- An `agents` entry `.`: each `.md` file below the source folder whose name is an agent name is an agent. Exclude a `README.md` with `exclude: ["README.md"]`.

A `.` entry walks the source folder as a declared folder, with `include` and `exclude`, and it passes over dot, underscore and `node_modules` names, so `_drafts/` and `.git/` stay out. It passes over another source's folder without a finding. A `tack.yaml` with a `.` entry declares that one kind: another resource key would read the same files, so `tack source check` refuses each other key with `declaration-schema-invalid`. To hold several kinds, keep the one `tack.yaml` and list each folder under its kind instead of `.`: each skill folder at the top is an entry of its own.

```yaml
version: 1
name: ops
skills:
  - path: deploy-service
  - path: rollback
agents:
  - path: agents
```

A source with a skills entry `.` whose folder holds `SKILL.md` is one skill, and the source is unhealthy with `source-is-one-skill`: register the folder above it, or import it with `tack import add`.

**Agents.** An `agents` entry declares a folder of agents, or one `.md` file: Claude Code subagent files, one Markdown file each, whose frontmatter opens on line 1 and holds `name` and a non-empty `description`, or the file is quarantined with `agent-frontmatter-invalid`. A `description` over the 1,024 characters of a skill's is the warning `agent-description-long` in `tack source check`, `tack source add`, `tack source relocate`, `tack source`, `tack status`, `tack doctor` and `tack sync`: the agent stays linked, and `tack-user-resources` quotes it whole. The name is the filename without `.md`, and `name` must equal it, or the file is quarantined with `agent-name-mismatch`. Tack links the file untranslated into `.claude/agents` for a project and `~/.claude/agents` for the user; other agent harnesses read another format, so `tack sync` notes that they get none. Every other frontmatter key, such as `tools` or `model`, is the agent's and Tack does not check it, but the frontmatter must be valid YAML: quote a `description` that holds `: `, or write it as a block scalar. An agent may depend on a skill it preloads, and a skill may depend on an agent. A Tack release older than the `agents` key refuses the whole source with `declaration-schema-invalid`, and its next applied sync removes that source's links: upgrade every machine that links the source before you add the key. The same holds for a profile with a `kind: agent` member.

```yaml
version: 1
name: review-team
agents:
  - path: agents
```

**Hooks.** A `hooks` entry declares a folder of hooks, or one `.json` file, in Claude Code's plugin hooks format: a JSON object with a non-empty `description`, a `hooks` object of event names, each with a list of matcher groups, and optional `metadata.tack`, the skill metadata YAML string. No other key is accepted, or the file is quarantined with `hook-file-invalid`. A group holds only `matcher` and a non-empty `hooks` list, and a handler only the keys its `type` takes in Claude Code's settings schema: Claude Code drops any other key when it rewrites the file, so Tack refuses it with `hook-file-invalid`. It refuses a number JavaScript cannot hold, such as `9007199254740993`, the same way. The name is the filename without `.json`. Events, matchers and handler values pass through untranslated. A hook runs a program on every matching event, so it is opt-in unless its metadata sets `activation: default`. Set that only when the operator agrees that everyone who links the source runs it; otherwise ship the hook in a profile, as the `author-tack-profiles` skill says. A command reaches its program by name on `PATH`, such as `tack script run`, or beside the hook's file with `${TACK_HOOK_DIR}`, below. An edit of the hook in its source reaches the harness at the next applied `tack sync`.

Only Claude Code and Codex get hooks, written into their settings files, not linked. Codex gets a hook only when it runs all of it, so a hook meant for both uses only events Codex runs and only `command` handlers, with no key but `type`, `command`, `timeout`, `statusMessage` and `async`; the sync preview lists a skipped hook with what Codex does not run. The `use-tack` skill owns the rest: which files, and how to settle each `settings-entry-*` warning. A Tack release older than the `hooks` key refuses the whole source with `declaration-schema-invalid`: upgrade every machine that links the source before you add the key.

```yaml
version: 1
name: review-hooks
hooks:
  - path: hooks
```

```json
{
  "description": "Adds the pending reviews to the next turn.",
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "command": "review-pending", "timeout": 10 }] }
    ]
  }
}
```

**A script beside the hook.** `${TACK_HOOK_DIR}` stands for the folder that holds the hook's file, so `hooks/guard.json` runs `hooks/check.sh` with `"command": "${TACK_HOOK_DIR}/check.sh"`. Make the script executable, or start it with its interpreter: `bash ${TACK_HOOK_DIR}/check.sh`. Sync writes the folder's absolute path, quoted so that one with spaces stays one word, with or without quotes of yours. Tack fills it in only in the `command` and `args` of a `command` handler, outside a comment, a heredoc and `$'…'`. The script runs from the source: an edit of it needs no sync, a moved source does.

- The path exists on one machine, so Tack skips such a hook in a project's `.codex/hooks.json`, which a team may commit. For Codex, the operator picks it with `--user`.
- Every `.json` file below the declared folder is a hook: `exclude` a JSON file that a script reads, or keep it outside.
- A bundle needs a `bundle-support` entry for the hook, as the `author-tack-profiles` skill says.

`tack source check` reports three faults, and the hook stays in the catalog:

- `hook-script-missing`: the path does not exist. An error when the command starts it, a warning when it only reads it. Add the file or correct the path.
- `hook-script-not-executable`: an error. Run `chmod +x` on the script, or start it with its interpreter.
- `hook-placeholder-unknown`: a warning. Write `${TACK_HOOK_DIR}` exactly, braces included, where Tack fills it in; no other `TACK_` placeholder exists.

`kind` is no key of a `tack.yaml`. `tack source check` refuses it with `declaration-schema-invalid` and prints the `tack.yaml` to write instead, with the kind's `.` entry.

A key a `tack.yaml` mapping names twice, anywhere in the file, is refused with `declaration-malformed`, which names the key and both of its lines. Keep one of them, or merge two lists into one.

## Description and guidance

A source tells agents what it holds and how to read, use and edit it in two optional keys:

```yaml
version: 1
name: team-handbook
description: The team's deploy and review skills, and its runbooks.
guidance:
  - when: Before you read or use any runbook.
    body: |
      Runbooks assume the staging cluster. The `personal/` folder holds one engineer's drafts:
      do not follow them as team practice.
  - when: Before you edit any skill or runbook of this source.
    body: |
      1. Create a `handbook/` branch before the first edit, never commit on `main`.
      2. Add a line to `CHANGELOG.md` for every skill you change.
maintainers:
  - platform-team
skills:
  - path: skills
docs:
  - name: runbooks
    path: runbooks
```

- `description` is a very short sentence that names what the source holds, such as its skills or runbooks: at most 160 characters, and far fewer is better. An agent picks the right source by it, and the guidance skill's description ends with it.
- `guidance` is a list of entries. Each `when` is one trigger line that says when the entry applies; each `body` says what to do, in Markdown addressed to agents. Guidance can say how to read the source, such as which parts are a team's and which are personal, as well as how to change it. Put first what must happen before the first edit. Each `when` takes at most 120 characters, and 360 together with the `; ` that joins them in the guidance skill's description, so many short lines fill it sooner; each `body` at most 1,024 bytes of UTF-8 and 2,048 together. Move a longer checklist to a skill or doc of the source and name it in the body.

For a source with `guidance`, `tack sync` writes one `LABEL-guidance-tk` skill in Tack's state, never in a source, in each project that links the source and for the user when it is linked for the user, and links it into the skills folder of every enabled agent harness adapter. Its description is one sentence per part, in this order: the source's skill names, every skill of the source in the catalog whether linked or not, within 300 characters and then `and N more`; that agents load it before they create or edit a skill or any other file of the source; each `when` line; and last the source's `description`. Within the limits it keeps to the 1,024 characters of a skill description, so Tack cuts nothing you wrote: write each `when` as the moment it applies, and keep the description short. Its body holds the description, real path, maintainers, every skill and agent of the source, and a Guidance section with every entry, its `when` in bold and its whole body quoted, in declaration order. Skills and agents follow the `tack.yaml`: one a declaration names keeps the declaration's place, and those a folder declaration finds sort by name at the folder's place, so adding, removing or reordering one makes the skill stale. A source without guidance gets no generated skill: agents read its description with `tack source --json`. When `LABEL-guidance-tk` would pass 64 characters, as a `name` over 52 characters makes it, the source gets no guidance skill and the check warns with `source-guidance-name-long`: shorten `name`. An empty `description`, an empty `guidance` list, or an entry with an empty or missing `when` or `body` makes the source unhealthy with `declaration-schema-invalid`. Text past a limit is a warning, `source-guidance-long`, at its field such as `guidance[1].body`, or `guidance` for the `when` lines or bodies together, with its size and the limit: `tack source check`, `tack source add` (which still registers the source), `tack status`, `tack doctor` and the `tack sync` preview report it, and the source stays healthy with all its links and its guidance skill. Its body still holds every body whole. When the text would push the description past 1,024 characters, the description first leaves out the source's `description`, then cuts the `when` lines at the end with `…`, and the warning `source-guidance-shortened` says which. After an edit, `tack status` reports the skill as stale until the next `tack sync`.

## Entries

A bad entry is quarantined alone: the rest of the source keeps working. `tack source` lists each declaration's patterns, resource count and problems, and `tack catalog --details` shows the entry that found each resource. A declaration that finds nothing, such as an empty folder before an import, is valid and shows `0`.

**Paths.** Every `path` is `.`, the source folder, or relative and `/`-separated, with no `.`, `..`, empty segment or backslash. After symlinks it must exist inside the source with the right type: a folder for `skills`, a folder or one `.md` file for `agents`, and a folder or one `.json` file for `hooks`. Everything found inside a declared folder must resolve inside that folder, or it is refused with `resource-boundary-violation`: declare the other path instead. Resource declarations may not overlap, so one file belongs to one declaration: two entries overlap when their paths are equal or one lies inside the other, and every overlapping entry is quarantined with `declaration-path-overlap`. A profile declaration counts as a file entry, so a profile inside a declared folder is refused too. An `exclude` on the outer folder entry that covers the inner path ends the overlap, because its walk never reaches that path: `skills` with `exclude: ["vendor"]` beside a `skills/vendor` entry. An `include` does not, since the walk still enters every folder. The finding names an `exclude` to add.

**Nested sources.** A source has one `tack.yaml`, at its top: declare every folder there rather than splitting a kind into a subfolder with a `tack.yaml` of its own. A nested `tack.yaml` is an edge case, such as a vendored repository that is a source already. Each `tack.yaml` marks the edge of a source. Below the source's root, a folder that holds `tack.yaml` and no `SKILL.md` is another source, registered or not, and this source never reads it: configurations never merge or inherit. An entry whose path is or lies inside such a folder is refused with `declaration-reaches-source`; declare those resources in that folder's `tack.yaml`. A skills or agents walk that meets one skips the folder and reports `declaration-reaches-source`; add `exclude: ["vendor"]` to the entry when the nesting is intended. A `tack.yaml` inside a skill folder is the skill's content. `tack source check` does not read a nested source either: it warns `nested-source-not-read` for each one it does not name, and names the check that reads them together, such as `tack source check . personal/ada`.

**Patterns.** `include` and `exclude` match a resource's path relative to the declared folder: a skill's folder path, or an agent's or a hook's file path. A resource is contributed when it matches an `include` (any path when absent) and no `exclude`. `exclude` always wins, and the order of patterns never matters.

- A last name without a wildcard covers that path and everything below it: `git`, `git/` and `git/**` mean the same, and `**/git` does it at any depth.
- A last name with a wildcard matches names at its own level: `*` in `include` is the top of the folder only. A bare `*` in `exclude` leaves out everything instead. Add `/**` to cover what is below, as `**/_*/**` does.
- To leave something out, name it in `exclude`, never as a negation in `include`: `exclude: ["git"]`. A folder whose relative path followed by `/` matches an `exclude` is not entered, so nothing inside it is read or reported, and `git/*` leaves out all below `git` too.
- A folder whose name starts with an underscore means nothing: exclude archives with `exclude: ["**/_*/**"]`.
- An empty pattern, or one that starts with `!` or `/`, is refused with `declaration-entry-invalid`, and its message says what to write. So are patterns on an entry that names one skill, agent or hook: they need a declared folder.

To leave out a group but keep one of its skills, use two entries. No `include` brings back what an `exclude` covers. The first entry never enters `skills/git`, so the two do not overlap:

```yaml
version: 1
name: team
skills:
  - path: skills
    exclude: ["git"]
  - path: skills/git/commit
```

**Skill folders are leaves.** A folder that holds `SKILL.md` is one skill and Tack never looks inside it for more skills: a `SKILL.md` below it is content. Tack finds skills and agents at any depth, and group folders never change a name.

**Imports.** `tack import add --into SOURCE --apply` writes a skill folder into a declared skills folder and one record per skill into the top-level `imports` key, after the comment `# Written by tack import`. Tack rewrites only that block, whole, and keeps every other byte of the file; hand edits inside it are lost. `imports` in flow style, with an anchor, indented or repeated, makes every import command refuse the source with the line number. The catalog never reads it. Tack stages a write in `.tack-import-staging/` at the top of the source; an entry that names that folder or a path inside it is quarantined with `declaration-path-invalid`.

## Declaration creation

`tack source add PATH --config '<json>'` writes `tack.yaml` from a declaration you write, never from a guess. The value is the declaration itself as JSON, with the keys and values of `tack.yaml` but no `version`: Tack writes `version: 1` into the file. `--config -` reads it from standard input. Any other text fails with `config-not-json`. `tack guide tack-yaml` lists every key, and `tack guide tack-yaml-schema` prints the JSON Schema. The `imports` key is refused with `config-imports-not-allowed`.

```sh
tack source add /absolute/path --config '{"name": "personal", "skills": [{"path": "."}]}'
tack source add /absolute/path --config '{"name": "personal", "skills": [{"path": "."}]}' --apply
tack catalog --details
```

For skills under `personal/skills` minus archived folders and a folder of agents, pass:

```json
{
  "name": "personal",
  "skills": [{ "path": "personal/skills", "exclude": ["**/_*/**"] }],
  "agents": [{ "path": "personal/agents" }]
}
```

`source add` checks the config as `tack source check` checks a `tack.yaml`. A config that does not decode fails (exit 2) with every issue, its field and its line; a missing `name` gets a suggestion. Otherwise the preview prints the `tack.yaml` that `--apply` writes, the source name for `SOURCE:KIND:NAME` pick references, and each entry's resources, count and problems. Run the same command again with `--apply` (pipe the same JSON again for `--config -`): it checks again, creates the file exclusively, then registers the source.

- `--config` on a source that has `tack.yaml` fails with `declaration-exists`: edit that file by hand.
- A bare `tack source add` on a folder without `tack.yaml` fails with `declaration-config-required` and suggests a declaration read from the folder's top. For a `scripts` folder it names each `.ts` file at its top, tests and `.d.ts` files left out: keep the ones that are Tack scripts and replace each `DESCRIPTION`.
- A folder a registered source's walk reaches, or that holds one of its declared paths, fails with `declaration-inside-source`: exclude the folder in that source first.
- A resource that cannot be read makes the preview partial; `--apply` still registers. When every entry has a problem and finds nothing, the preview is partial with `declaration-loads-nothing` and `--apply` fails with it: fix the entries first.

Registration is permissive: repeat `tack source check` until clean, then verify `catalog --details`. A declaration written before a failed registration stays to inspect and repair.
