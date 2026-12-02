# The path of one command

A command is one **tag** (`pick-include`, `state-clean`), and every part of it is keyed by that tag. The tag spells the command path, so `tack pick include` is `pick-include`; a final `list` names the group's bare command (`pick-list` is `tack pick`). Read `status` end to end as the example: `cli/commands/status.ts`, `cli/routes/status.ts`, `features/status/status.ts` and its view in `cli/human`.

## Build a command with the command builder

Every command is built with the command builder in two halves. The `adapter` group is the example: `cli/commands/adapter.ts` and `cli/routes/adapter.ts`.

1. **Spec.** In the family file of `cli/commands`, `defineCommand` from `@tackup/definitions` declares the tag, that the core defines it (`"core"`), the grammar (with `...previewApply` for `--apply`), an optional `decode` that validates the parsed grammar into the request, the write reach, the payload schemas of each slot, an `inverse` for the other half of a pair, and the help: its row in `tack --help`, its description and examples. The write reach decides the mode; the spec type refuses a `files` command without `--apply`, a plan and an applied slot. Add the spec to `coreSpecs` in `cli/commands/core-specs.ts`, in the order its group lists subcommands.
2. **Tree.** A group whose bare command lists is `groupCommand(<the list spec>)` in `cli/commands/command-tree.ts`. When its commands share flags, such as `--project` and `--cwd` of `docs`, declare the group once with `defineGroup` and name it in each spec as `group`: the parent parses the shared flags before or after the subcommand, and each `decode` receives them with the command's own. `packages/definitions/src/docs-commands.ts` is the example. A spec one word deeper than a bare list spec makes that spec the head of a nested group, as `script history`. A group with no bare command, such as `script`, is `parentCommand(<its defineGroup>)` with a `description`; a single top-level command, such as `types`, is `leafCommand(<its spec>)`. `packages/definitions/src/scripts-commands.ts` is the example.
3. **Use case.** Put the behaviour in `features/<folder>` and return typed facts and typed failures. A preview-and-apply command runs through `previewOrApply` in `features/writer/recovered-writer.ts`.
4. **Implementation.** In the family file of `cli/routes`, `implement(spec, { run, view })`: `run` receives the decoded request and a context with `stateOptions` and `outcome`, one builder per declared slot and `report` for several slots at once, each led by the slot's `kind`; a builder's notes add warnings, and a warning makes the run partial unless `partial: false`. `view` is a `HumanView` from `cli/human`. Add the command to `coreCommands` in `cli/routes/index.ts`. A run that may address the user target sets `needsHome`. A new failure gets its public code in `cli/envelope/errors.ts`.
5. **Help map.** Place `specRow(spec)` in the group of `operationMap` (`cli/human/help-map.ts`) its row names.
6. **Guidance.** Update the reference page that owns the command in `apps/website/docs/docs/reference`, and the built-in skills, as the `maintain-tack` skill says.

The `Invocation` member, the declaration, the route and the view registry entry derive from the pair; `test/command-builder.unit.test.ts` checks the rest. No module names a tag outside its spec, its implementation and their tests: a route fills its payloads through the context's `outcome`, never through the tag.

## A command of an extension

An extension's spec is in `@tackup/definitions` (`docs-commands.ts`, `scripts-commands.ts`), so the grammar, help and completion know it while the extension is off and refuse it with `extension-disabled`. Its implementation is in the extension's package (`packages/extension-docs/src/commands.ts`), built with `implementFor<ExtensionHost<Services>>()`: the run reads Tack state through the extension's host (`DocsHost`, `ScriptsHost`), and its view uses the core's view kit. The package's default export (`src/index.ts`) lists its commands, slots and explorer changes. Only `bootstrap/extension-modules.ts` imports a package, and a run loads only the packages of the extensions enabled on the machine.

## What fails when a step is missing

| Missing or wrong                                          | Caught by                                                                                                                                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A spec left out of `coreSpecs` or an extension's specs    | Compiler: `commandDeclarations` `satisfies` a record over every tag of `Invocation`                                                                              |
| Route or view                                             | `test/cli-host-routes.unit.test.ts`, over the routes and views of the core and every extension                                                                   |
| An extension package left out of the loader               | Compiler: the table in `bootstrap/extension-modules.ts` is typed over every extension ID                                                                         |
| A view reading the wrong payload type                     | Compiler: `HumanView<Tag>` receives `DeclaredPayload<Tag, Slot>`                                                                                                 |
| The tag's path does not parse to the tag                  | `test/cli-parser.unit.test.ts`, whose operand table is itself checked over every tag                                                                             |
| Manifest and declarations disagree                        | `test/cli-discovery.unit.test.ts`                                                                                                                                |
| Help map mode differs from the declared one               | `test/help-map.unit.test.ts`                                                                                                                                     |
| A payload its schema does not decode                      | `test/payload-declarations.unit.test.ts` over the captured envelopes, and every `--json` run in the in-process host runner (`test/support/declared-payloads.ts`) |
| A view that overflows 40, 80 or 120 columns or leaks ANSI | `cli/human/render.test.ts`                                                                                                                                       |
| A skill that names a removed command or flag              | `test/guidance-commands.repo.test.ts`                                                                                                                            |

Subprocess runs are not decoded against the declarations, and no test catches a wrong sentence in a help text or a skill: run the command.

## Rules of thumb

- A route is transport. When a route grows a branch about Tack's rules, that branch belongs in the use case, so the explorer and the command cannot drift apart.
- The explorer stages changes the operator could type as commands, and runs the same use case checks on its batch before the first write (`features/choices/pick.ts` is the model).
- What is a contract is in `apps/website/docs/docs/reference/automation.mdx#stable-payloads`: a text view is not one. Any change to a stable `--json` payload is a breaking change, listed in the pull request.
