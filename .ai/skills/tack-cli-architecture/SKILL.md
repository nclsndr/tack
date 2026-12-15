---
name: tack-cli-architecture
description: Where code goes in Tack - the CLI's layers, the layers inside the larger packages, the path of one command, the domain language, which workspace may depend on which, where a helper two layers or packages share lives, and the decisions behind them. Use before adding a resource kind or a new place Tack writes (run its lifecycle sweep), adding a command, feature or domain concept to `apps/cli`, adding a module or folder to a package, moving code between layers or workspaces, placing a shared helper, or adding a workspace or a dependency between workspaces. Code and test rules are the repo-code-quality skill.
---

# Where code goes in Tack

The repository's workspaces and what each may depend on are in [references/packages.md](references/packages.md), with the layers inside `definitions`, `extension-docs` and `extension-scripts`. This page places code inside `apps/cli`.

The public contract (modes, the envelope, payload kinds, the stable set, exit codes, selectors and diagnostic codes) is defined in `apps/website/docs/docs/reference/automation.mdx`, `commands.mdx`, `commands/sync.mdx` and `selection.mdx`; this skill places the code that keeps it.

`apps/cli/src` is six layers, lowest first. A module imports only its own layer and the layers its row allows; `test/repo/architecture-boundaries.repo.test.ts` enforces this table and the rules below it.

| Layer       | Holds                                                                                | May import                       |
| ----------- | ------------------------------------------------------------------------------------ | -------------------------------- |
| `domain`    | Schemas, identities, policy and plans: what is stored or two features share. No I/O. | `domain`                         |
| `services`  | The tag and interface of each injected capability                                    | `domain`                         |
| `platform`  | Live implementations of services over files, Git and processes                       | `domain`, `services`             |
| `features`  | Use cases that drive services and domain policy                                      | `domain`, `services`             |
| `cli`       | From argv to the public envelope and its text view                                   | `domain`, `services`, `features` |
| `bootstrap` | The composition root: builds the live layers once                                    | everything                       |

`platform` and `features` are siblings and never import each other. Inside `cli`, the folders `commands`, `envelope`, `human`, `explorer`, `routes` and `host` follow the same rule, in that order.

## Where new code goes

- **A command**: one spec and one implementation, which share its tag; the view is part of the implementation. Follow [references/command-lifecycle.md](references/command-lifecycle.md) step by step; the compiler names most of what is missing.
- **Behaviour a command performs**: a use case in `features/<folder>`, called by the route and by the explorer when it offers the same change. The route keeps only transport: reading flags and input, wording diagnostics, encoding the outcome.
- **A domain concept**: its word in `CONTEXT.md` first, then the same word in code. Read [references/domain-language.md](references/domain-language.md) before naming a type or a folder.
- **A resource kind, or a write surface** (a file, folder or record Tack did not write before): run the sweep in [references/lifecycle-sweep.md](references/lifecycle-sweep.md) while you design it, and again on the finished change. It walks every command that creates, changes, forgets or removes records, and the PR body carries its table.
- **A schema**: in `domain` when the state file stores it or two features share it, otherwise beside the feature that produces it.
- **A capability a test must replace**: a small service in `services`, its live layer in `platform`, supplied once by `bootstrap`. Pure policy stays a plain function in `domain`.
- **A move between layers or folders**: run the boundary test after each move; it names the import or the cycle that breaks the order.
- **A helper two layers or packages need, a module in a package, a dependency between workspaces, or a new workspace**: read [references/packages.md](references/packages.md). It holds the workspace charter, which `workspace-charter.repo.test.ts` enforces, the package layer tables of `package-layers.repo.test.ts`, and the lowest home for a shared helper.

## Before you restructure

Read [references/decisions.md](references/decisions.md): it says why the current shape was chosen, which restructurings were weighed and declined, and what the code deliberately leaves alone. For each import rule and the test that asserts it, read [references/layers.md](references/layers.md).
