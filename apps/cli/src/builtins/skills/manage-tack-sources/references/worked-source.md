# Worked source: quality tools

This example uses three separately registered directories: `quality-tools`, `base-skills` and `audit-tools`. Source labels describe the content. Register all three before checking dependencies.

## Declare several resource paths

Create this layout in `quality-tools`:

```text
quality-tools/
  tack.yaml
  skills/
    delivery/review/SKILL.md
    delivery/review/references/checklist.md
    delivery/_drafts/experiment/SKILL.md
    git/SKILL.md
  vendor/skills/format/SKILL.md
  labs/one-off/SKILL.md
  agents/reviewer.md
  agents/release.md
  agents/generated/changelog.md
  prompts/review.md
```

Write `quality-tools/tack.yaml`:

```yaml
version: 1
name: quality-tools
maintainers: [platform-team]
depends-on: [base-skills, audit-tools]
skills:
  - path: skills
    include: ["delivery", "git"]
    exclude: ["**/_*/**"]
  - path: vendor/skills
  - path: labs/one-off
agents:
  - path: agents
    include: ["**/*.md"]
    exclude: ["generated"]
  - path: prompts/review.md
```

The skill names are `review`, `git`, `format` and `one-off`. `delivery` is a group folder; it never prefixes `review`. Every skill's frontmatter name must match its folder. `references/checklist.md` is content delivered with `review`. A skill is a leaf: another `SKILL.md` inside `review` would remain content, not become a second skill.

Patterns match paths relative to each declared folder. Under `skills`, `delivery` covers everything below that folder, so `delivery/review` loads; `delivery/_drafts/` matches the exclude and is not entered. `git` covers the one skill `git`. Under `agents`, `reviewer.md` and `release.md` load and `generated/changelog.md` does not. The single-skill entry `labs/one-off` takes no patterns. The three skills paths are disjoint: do not also declare `skills/delivery/review`, because it overlaps `skills`, whose walk enters `delivery`. An `include` never ends that overlap; `exclude: ["delivery"]` on the `skills` entry does, and is how to leave out a group but keep one of its skills ([patterns](tack-yaml.md#entries)).

The agent `review` and skill `review` coexist because they have different kinds.

`agents/reviewer.md` is the agent `reviewer`, a Claude Code subagent file linked as written. Its `name` must equal its filename, and its edge brings the skill it preloads:

```markdown
---
name: reviewer
description: Reviews a change against the team checklist.
tools: Read, Grep, Glob
skills: [review]
metadata:
  tack: |
    version: 1
    dependencies:
      - quality-tools:skill:review
---

You review the change you are given against the checklist of the review skill.
```

## Pair source dependencies with skill metadata

The separate `base-skills` directory holds its skills at its top, such as `lint/SKILL.md`, and nothing else, so its skills entry is the source folder itself, `.` (`tack source add PATH --config -` writes it from the same declaration as JSON):

```yaml
version: 1
name: base-skills
skills:
  - path: .
```

In `audit-tools`, provide `skills/audit-lint/SKILL.md`, never a second `lint`: a skill name is unique across the sources (see [Resolve name clashes](#resolve-name-clashes)):

```yaml
version: 1
name: audit-tools
skills:
  - path: skills
```

Each `SKILL.md` needs a `name` equal to its folder name, such as `name: lint`, and a non-empty description. In `quality-tools/skills/delivery/review/SKILL.md`, write:

```markdown
---
name: review
description: Review a change using the repository checks and lint guidance.
metadata:
  tack: |
    version: 1
    activation: opt-in
    user-activation: opt-in
    dependencies:
      - quality-tools:skill:git
      - base-skills:skill:lint
      - quality-tools:agent:release
---

Read references/checklist.md before reviewing the change.
```

`git` resolves in the requester's own source, `quality-tools`. `lint` resolves in `base-skills`, which `depends-on` allows. The edge to the local `release` agent selects it whenever `review` is selected. `depends-on` alone selects nothing: the per-resource edges say which resources are needed. Required edges can select opt-in dependencies; an explicit exclusion blocks the requester. See [metadata rules](metadata.md) for activation defaults.

## Resolve name clashes

Each skill name, and each agent name, is unique across Tack's sources, the built-in ones included. Had `audit-tools` also held `skills/lint/SKILL.md`, `tack source add`, or `tack source relocate` to a folder that held it, would refuse it with `resource-name-taken`, naming both `lint` skills and their sources, before it writes anything; `tack import add` refuses a skill named like one another source holds, and `tack extension enable` refuses an extension while a source holds the name of one of its built-in skills. Rename one, never a built-in one: its folder and its frontmatter `name`, as `audit-lint` here.

A clash that arrives later, as a `git pull` that brings a second `lint` into `audit-tools`, is the same error `resource-name-taken`, naming both skills and both sources: `tack source check` of either source, `tack source`, `tack catalog`, `tack status` and `tack doctor` report it and exit 1. Both stay in the catalog, and the edge `base-skills:skill:lint` still names one of them. Rename one again, which settles it for everyone. Until then, an operator chooses with a qualified reference such as `tack pick include base-skills:skill:lint --project PROJECT`. Qualification chooses a candidate; including both skills still causes a delivery collision. If both are selected by default, explicitly include the desired candidate or exclude the other.

Within `quality-tools`, adding `vendor/skills/review/SKILL.md` would instead duplicate the same kind and name in one source. Both skills would be quarantined, and `quality-tools:skill:review` would not resolve the duplicate. Rename the new folder to `vendor-review` and its frontmatter to `name: vendor-review`, or exclude `review` from the `vendor/skills` declaration. No source label can distinguish two same-kind resources inside one source. Two sources with the same label also need distinct `name` values before that label can qualify references.

## Check the authored source

Create the files before registration, by hand or with `tack source add PATH --config '<json>'`. Check the three sources together, repair findings, then register them with absolute paths:

```sh
# One run checks the three together, so the depends-on edges between them resolve.
tack source check /absolute/path/base-skills /absolute/path/audit-tools /absolute/path/quality-tools
# Fix local findings and repeat the check until clean.
tack init # if Tack is not set up; it writes at once
tack source add /absolute/path/base-skills # preview; read it, then add --apply
tack source add /absolute/path/base-skills --apply
tack source add /absolute/path/audit-tools --apply
tack source add /absolute/path/quality-tools --apply
tack source
tack catalog --details
tack doctor
```

Read every declaration's count and problems: an empty declaration is valid, so an exit code alone does not prove that a pattern found the intended resources. The qualified picks above change state at once; register a test project before trying them, and preview `tack sync --project PROJECT` before applying delivery.
