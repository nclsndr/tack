---
name: maintain-tack
description: Keep all content - built-in and repo skills, website docs, copy and demo, printed guides, command help, READMEs, CONTEXT.md - true to what Tack does. Use at two moments of every PR that changes behavior, bug fixes included - when the implementation is finished, to align the content, then before calling the PR ready, to review the diff against the content. Names what to update and what to compare.
---

# Maintain Tack's guidance

Agents on every machine operate Tack and author sources from its built-in skills, and nothing else tells them what changed. **Change the skills and the website docs in the same PR as the behavior**: a PR that alters what they describe is not done until they say the new thing. Code placement is the `tack-cli-architecture` skill; code and test rules are `repo-code-quality`.

## What to update

The core's skills are in `apps/cli/src/builtins/skills`, those of the extensions in `packages/extension-docs/builtin/skills` (`use-tack-docs`, `write-reader-figures`) and `packages/extension-scripts/builtin/skills` (`author-tack-scripts`).

| File | Owns |
| --- | --- |
| `use-tack/SKILL.md` | Finding resources, the executable, state and scope, preview and apply, the stable JSON contract. |
| `use-tack/references/setup.md` | `init`, the built-in skills, sources and projects, the extension switches, upgrade, state format, running a checkout. |
| `use-tack/references/selection.md` | Selection defaults, picks, profile layers (order, diagnostics), `sync`, the adapter table and what each adapter delivers. |
| `use-tack/references/imports.md` | `import add`, `import remove`, `import check` (experimental) and the `imports` records. |
| `use-tack/references/maintenance.md` | Refresh, cleanup, removal reasons, links in the way, hook entries with their removal and warnings, authoring checks, fixed profiles. |
| `use-tack/references/output.md` | The JSON envelope, the stable payloads, exit codes and `internal-error`. |
| `use-tack/references/explore.md` | `tack explore` modes, rows and keys, for an agent to explain to the operator. |
| `use-tack/references/onboarding*.md` | The setup that `tack guide onboarding`, `onboarding-2` and `onboarding-3` print. Printed guides take no relative links (name `tack guide TOPIC`); each prints in under 8,000 characters and ends with the command for the next part. |
| `use-tack/references/day-two.md` | The commands for a new project, worktree, clone, source, skill, script or docs after setup, for turning a hook, an adapter or a profile on or off, and for a project's Codex hook file. |
| `use-tack/references/agent-instructions.md` | The Tack section for a project's `AGENTS.md`: when to offer it, which file gets it, its exact text. |
| `manage-tack-sources/SKILL.md` | The source `tack.yaml`, resource names and metadata, dependencies, name clashes, catalog issue fixes. |
| `manage-tack-sources/references/catalog-issues.md` | Reading `source` and `catalog`, file faults, the fix for each catalog issue, bundle-provided sources. |
| `manage-tack-sources/references/tack-yaml.md` | Every `tack.yaml` key and version, declared paths, patterns and `profiles` declarations. |
| `manage-tack-sources/references/metadata.md` | Resource metadata keys and where a `depends-on` edge resolves. |
| `manage-tack-sources/references/worked-source.md` | A complete source: layout, patterns, scripts, docs, dependencies and name-clash fixes. |
| `author-tack-profiles/SKILL.md` | Profile files, source linkage, `profile save`, layers (`enable`, `disable`), hooks in a profile, fixed application and bundles. |
| `author-tack-profiles/references/apply.md` | Fixed application: isolation, force, user targets, retained inventory, skipped members, how a fixed context ends, profile mode in `tack explore`. |
| `author-tack-profiles/references/copy-workflows.md` | What `profile save`, `profile enable` and `profile apply` each write, with worked commands. |
| `author-tack-profiles/references/bundles.md` | `bundle-support`, export, inspect, check and apply, integrity and retention. |
| `prepare-tack-checkout/SKILL.md` | Linking a repository's skills at the start of work in a new clone or worktree, and the approval its section gives. |
| `use-tack-docs/SKILL.md` | Docs attachment, search, the writing destination and `tack source check` on documents; which reference to read. |
| `use-tack-docs/references/declare-docs.md` | The `docs` key of `tack.yaml`, its `reader` settings, the `.` entry and its catalog issue. |
| `use-tack-docs/references/docs-maintenance.md` | Docs mounts in sync, removal, cleanup, status and explore, and what stays while docs is off. |
| `use-tack-docs/references/docs-in-profiles.md` | Docs in enabled and applied profiles, fixed contexts and bundles. |
| `use-tack-docs/references/review.md` | `tack docs review wait`: the loop, how each agent waits, what a review holds, what can fail. |
| `write-reader-figures/SKILL.md` | When to draw, which component, the rules, `tack source check`. Update it with the reader's figure catalog. `references/figure-components.md` and `references/figures/` are generated: run `bun run figures:reference`. |
| `write-reader-figures/references/rules.md` | The `System` and `Schema` rules, where to be bold, deriving figure data from code. |
| `write-reader-figures/references/document-components.md` | Authored figures, icons, callouts, tabs, terms and questions. |
| `author-tack-scripts/SKILL.md` | Declaring, running and inspecting scripts, and where its references are. |
| `author-tack-scripts/references/run-scripts.md` | `script run`, `script show`, `script types` and the run history. |
| `author-tack-scripts/references/script-api.md` | Writing a script with `defineScript`: arguments, secrets, the run context, outcome codes and dependencies. |
| `author-tack-scripts/references/scripts-in-sources.md` | The `scripts` entry of `tack.yaml`, its paths, overlap and catalog issues. |
| `author-tack-scripts/references/scripts-in-profiles.md` | Scripts in profiles, application and bundles. |
| `packages/extension-*/builtin/guides` | The sections an extension adds to `tack guide day-two` and the onboarding parts while it is on, one file per guide. |

`apps/cli/src/builtins/tack.yaml` declares the core's built-in skills, and `packages/extension-ID/builtin/tack.yaml` those of an extension, which join the catalog while it is on. Add a skill there only on purpose: every built-in skill is installed for the user by default.

## Website, help and READMEs

- The website docs in `apps/website/docs/docs`, published on https://tackup.dev/docs/, are the one home of the user documentation, for people and agents: a guide per task, a `reference/commands/` page per command group, and a `reference/` page for every file format, code and payload. Skills summarize them and must agree. A change to user-facing behavior updates the page that owns it in the same PR; add a page to the sidebar in `apps/website/rspress.config.ts` when none fits. Each command's usage, flags, output and examples come from the CLI grammar: after a change to a command or its help, run `bun run commands:reference`, and give a new command a section on its group page in `apps/website/components/command-groups.ts`; a website test fails until both are done. Many diagnostic codes are not documented yet: give a code you add or change its line in the page that owns it.
- The landing and features pages take their copy and sample output from `apps/website/components/{landing,features-page}`, and the demo from `apps/website/demo`. Samples such as `recorded` in `agent-walkthrough.ts` are typed in by hand: compare them with a run.
- Command help is in the command specs and `cli/human/help-map.ts`; hints and errors sit beside the code that prints them.
- `CONTEXT.md` is the glossary.
- READMEs never restate the docs. The root README says what Tack is and how to install it, and links to tackup.dev. A package README says what the package is, how to run, build and test it locally and where its code lives, then links to the docs. Move product or reference text found in a README to the docs page that owns it.

## What to compare

Run these against your change and read the code, not the skill, to decide what is true.

| If the change touches…                                        | Compare with…                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A command, subcommand, flag, alias or default                 | `bun tack --help` and `bun tack PATH... --help`, the specs in `cli/commands` and, for an extension, `packages/definitions/src/{docs,scripts}/commands.ts`, and the operation map in `cli/human/help-map.ts`. The `list` alias is not in the map: read `cli/commands/list-alias.ts`. |
| Which flags combine, which selector a command needs           | The command's spec and its route in `apps/cli/src/cli`, or its implementation in `packages/extension-ID/src`. A flag that "requires" another is a claim to test.                                                                                                                                    |
| JSON payloads, `kind` names, stable commands                  | The payload schemas in `domain/*/*-schema.ts` and `packages/definitions/src`, and `cli/commands/manifest.ts`. The stable set is in `apps/website/docs/docs/reference/automation.mdx#stable-payloads`.                                                                                               |
| Human output, `--format`, color, `next` | The views in `cli/human`. Skills teach the text view and its `Next` block, and say that text views are unstable and not to be parsed. |
| Diagnostic or quarantine codes                                | The string literals in `apps/cli/src` and `packages/extension-*/src`. Codes are kebab-case; script run outcome codes are snake_case.                                                                                                                                                                |
| Docs conflict reasons, mounts, search | `packages/extension-docs/src` (`docs-links.ts`), the code table of `reference/automation.mdx` and the `use-tack-docs` references. Update every name, not one. |
| Adapters, delivery paths, which kinds an adapter delivers | `domain/adapters/adapter.ts`, the adapter table and the Hooks section in `selection.md`, and the tables of `harness-support.mdx` and `features.mdx`. |
| A resource kind: its traits, a kind added or removed | `domain/resources/kinds.ts`. Every page and skill that lists kinds: search for the other kinds' names, the website copy in `apps/website/components` included. |
| Hooks: the hook file, its folder placeholder and script checks, settings files, entries, drift, `--force`, what a removal leaves | `domain/settings-entries`, `features/sources/hook-scripts.ts`, `features/settings-entries/hook-entries.ts`, `features/choices/project-hooks.ts`, the hook fields of `adapter.ts`, `reference/tack-yaml.mdx#hooks`, `guides/remove.mdx`, `guides/check-health.mdx`, `guides/profiles.mdx`, `harness-support.mdx`, and `use-tack` with its `selection` and `maintenance` references. |
| Source format: keys, paths, patterns, names, overlap | `domain/sources/source-schema.ts`, and `resource-declarations.ts`, `declared-path.ts` and `docs-discovery.ts` in `features/sources`. The pattern rules are in `packages/definitions/src/shared/patterns.ts`, also for the reader's `content` setting: compare the Patterns text of `tack-yaml.md`, `declare-docs.md`, `reference/tack-yaml.mdx` and `reference/docs.mdx`. Only the pattern grammar is shared: discovery does not enter an excluded folder, while the reader matches each document on its own, so a wildcard in `exclude` such as `git/*` leaves out more in a declaration. |
| Skill, agent or hook metadata, activation, dependency rules | `features/sources/resource-frontmatter.ts`, `features/choices`, and the metadata section of `manage-tack-sources`. |
| Source or project health, `doctor` checks | `features/doctor`, `source-schema.ts` warnings, and `manage-tack-sources/references/catalog-issues.md`. |
| The generated skills: each `<label>-guidance-tk` and `tack-user-resources` (names, descriptions, bodies, the names they hold) | `domain/generated/` and `features/reconciliation/generated-skills.ts`; then the routing line of `use-tack/SKILL.md`, the generated skills paragraph of `use-tack/references/selection.md`, `manage-tack-sources/references/tack-yaml.md`, `guides/source-guidance.mdx`, `reference/selection.mdx#generated-skills`, `reference/tack-yaml.mdx#description-and-guidance`, the `Generated skill` entries of `CONTEXT.md` and the sample outputs that list a namespace's generated skills. |
| Profiles, fixed application, the `profile` commands | `domain/profiles`, `features/profiles/profile-*.ts`, `cli/commands/profiles.ts`, and `author-tack-profiles` with its `apply` and `copy-workflows` references. |
| Profile layers: order, diagnostics, `enable` and `disable` | `domain/choices/profile-layer.ts` and `profile-layer-schema.ts`, `features/profiles/profile-layer.ts`, `selection.md`, `reference/selection.mdx` and `reference/commands/profile.mdx`. |
| Profile bundles: format, export, check, apply, retention | `domain/bundles`, `features/profiles/bundle-*.ts`, and `author-tack-profiles/references/bundles.md`. |
| Install, upgrade, release, state format, built-in skills | `domain/self/upgrade-guide.ts`, `release.ts` (built-in copies), `scripts/package/build.command.ts` (the bundled CLI without runtime dependencies, and `@tackup/docs`), `reference/setup.mdx`, `reference/commands/init.mdx`, and `use-tack` with its `setup` reference. |
| Extensions, their switch and payload packages | `packages/definitions/src/extension`, `domain/extensions`, `domain/self/packages.ts`, `features/extensions`, the Extensions section of `reference/setup.mdx` and `use-tack` setup. |
| Script API or declaration                                     | `packages/core/src/script-api.ts`, `packages/extension-scripts/src/platform/script-api-adapter.ts`, `packages/definitions/src/scripts`, and the `author-tack-scripts` skill and its references. After an API change, run `bun run script-api:types`.                                                |
| Reader settings or the frontmatter of a document | `packages/docs/src/config.ts` (the keys), `packages/docs/src/resource-config.ts` and `packages/docs/src/authoring/frontmatter.ts`, the Frontmatter, Reader settings and Check docs sections of `reference/docs.mdx`, and `use-tack-docs` with its `declare-docs` reference. |
| Which documents load, and why one is skipped | `packages/docs/src/import-check.ts`, `source.ts` and `project-corpus.ts`, `packages/extension-docs/src/reader/resource-rule.ts` (the check's codes), the Imports, The reader and Check docs sections of `reference/docs.mdx`, the failures part of `reference/commands/docs.mdx`, `use-tack-docs` with its `declare-docs` reference, and Corpus and Skipped page in `CONTEXT.md`. |
| Page reviews: questions, the batch, `tack docs review wait` | `packages/definitions/src/docs/review.ts`, `packages/extension-docs/src`, the `use-tack-docs` review reference, `write-reader-figures/references/document-components.md` and `reference/docs.mdx`. |
| The package build, its manifests or a release workflow | `scripts/package/manifest.ts`, `.github/workflows/README.md#releases`, the Releases part of `CONTRIBUTING.md`, `apps/cli/npm-readme.md` and `packages/docs/npm-readme.md`. |
| A figure component, its props, its budget or the figure check | `packages/docs/src/figures/reference.ts` (the contracts the skill's reference is generated from) and the `write-reader-figures` decision table. |

## Procedure

Two steps, in this order, for every PR that changes behavior. When the code changes again after either one, run both again for that change.

### Align: the last step of the implementation

Start when the behavior is final.

1. List what the change makes true, false or new for an agent or an author, removed behavior included: deleted flags, renamed codes, retired layouts. For a new resource kind or write surface, also run the lifecycle sweep of the `tack-cli-architecture` skill and put its table in the PR body.
2. Search all content for every name involved, and for the plain words a page would use for the behavior, since most stale sentences name no flag or code: `git grep -nIi "WORDS" -- '*.md' '*.mdx' '*tack.yaml' apps/website apps/cli/src packages/definitions/src packages/extension-*/src ':!*.test.ts*'`. For a common word such as `hook`, count the hits per file with `-c` first, then read file by file, prose before code. Fix each statement that is no longer true, and add what is new where the page or skill that owns the topic teaches it.
3. Exercise the claim, do not trust the prose: run the command the skill tells an agent to run, on a source built from the skill's own example, with a throwaway `HOME` and an explicit `--state-dir` under `mktemp -d`. Never use the real `~/.tack`. When a command registers or syncs a project, run `apps/cli/src/main.ts` by its absolute path from a folder outside the repository, since `bun tack` runs in the checkout.
4. Run `bun --bun vitest run apps/cli/test/repo/guidance-commands.repo.test.ts apps/cli/test/repo/guidance-drift.repo.test.ts apps/cli/test/repo/builtin-skill-size.repo.test.ts apps/cli/test/repo/builtin-skill-guidance.repo.test.ts`. A new adapter, declaration key or code is picked up automatically; a new family of codes needs its prefix in `scripts/guidance/drift.ts`.
5. Run `bun run check`, then re-read the diff of the skills as an agent who has only that text.

### Review: the diff against the content

A second look before the PR is ready, best done by a fresh reader who did not write the change, such as a subagent given only the branch and this skill.

1. Read the full diff, `git diff origin/main...HEAD`, and list each behavior it changes, as before and after, with what a command the diff does not touch now does differently. Build the list from the code, not from the PR body or the list of the align step.
2. For each behavior, search as in step 2 of Align and read every statement found, above all the ones the diff does not touch. Compare each with the code or with a run, as in step 3 of Align.
3. Fix what is wrong about these behaviors, a sentence that was wrong before the change included, then review the fix the same way. The review is done when every behavior on the list has been searched and a pass finds nothing wrong.
4. Say briefly in the PR body what was checked, or that no content is affected.

## What the tests catch, and what they do not

- `guidance-commands.repo.test.ts` fails when a built-in skill, a reference page, `AGENTS.md`, `CONTRIBUTING.md` or a golden path names a command, flag or diagnostic code the executable no longer has, when the stable-JSON set or the adapter table drifts, or when the source skill misses a declaration key or quarantine code. It decodes fenced `version: 1` declarations and worked frontmatter and metadata examples with the real decoders: keep examples fenced as `yaml` or `markdown`, and keep the worked-source reference's three declarations.
- `guidance-drift.repo.test.ts` fails on a resource tier Tack removed, the retired folder-based layout, and retired resource groupings and source labels.
- `builtin-skill-guidance.repo.test.ts` fails when the `use-tack` skills leave a command of the tree undocumented or lose a sentence it pins, and checks the shape of `manage-tack-sources`, `prepare-tack-checkout` and the printed guides. `builtin-skill-size.repo.test.ts` enforces the budgets below.
- None catches a wrong sentence or a stale sample output; the review step does. "Requires `--project`", "plans only docs mounts", "agents reach every harness" are behavior claims: read the handler and run the command.

## Writing rules for the skills

- Never hard-wrap skill prose, built-in or in `.ai/skills`: a paragraph or list item is one line. The same holds for the text `apps/cli/src/domain/generated/` writes into the generated `<label>-guidance-tk` and `tack-user-resources` skills, which quote the guidance bodies and descriptions of sources as their authors wrote them.
- Keep every built-in `SKILL.md` at 7,000 bytes or less, frontmatter included, and every reference at 20 KiB or less: Codex and Cline cut a skill body at 8,000. The body holds the triggers, the safety rules and the core procedure. A branch, operator-only help such as the `tack explore` keys, a wide table or a complex worked example goes to a reference behind a pointer that says when to read it.
- Tack commands in a skill carry no `--json`: agents read the text view, and `--json` is for exact state fields or a structured answer from a stable payload. Preview before `--apply`, and say which commands change state immediately.
- Describe what Tack does now. Skills ship with the package the operator installed: no retired layout, removed flag or future release.
- Leave `version` out of the `source add --config` JSON that guidance, help, hints and suggestions show: `planSourceScaffold` passes `versionOptional` to `validateDeclaration`, which fills in `sourceDeclarationVersion`, and `--apply` writes `version: 1` into the `tack.yaml`. A `tack.yaml` on disk still needs `version`, so YAML examples of the file keep `version: 1`. `guidance-commands.repo.test.ts` fails on JSON that names it or YAML that lacks it.
- Describe resources by source, kind and name. `maintainers` is descriptive contact information; it grants no permissions and defines no resource grouping. Filesystem link ownership and repository visibility are separate concepts.
- Pair `depends-on` with resource metadata, and show how to resolve each name clash an example creates.
- Keep a fact in the skill that owns it and name that skill from the others. The source format belongs to `manage-tack-sources`; operating Tack belongs to `use-tack`.
- Keep the operator's machine, paths outside `$HOME/.local` and `~/.tack`, and people (other than as an example of `maintainers`) out of the skills.
- When code and a skill disagree and the code looks wrong, report the bug in the PR and keep the skill true to the shipped behavior.
