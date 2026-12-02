# The path of one command

A command is one **tag** (`pick-include`, `state-clean`), and every part of it is keyed by that tag. The tag spells the command path, so `tack pick include` is `pick-include`; a final `list` names the group's bare command (`pick-list` is `tack pick`). Read `status` end to end as the example: `cli/commands/status.ts`, its row in `cli/commands/declarations.ts`, `cli/routes/status.ts`, `features/status/status.ts` and its view in `cli/human`.

## Build a command with the command builder

A new command, and a group that moves, is built with the command builder in two halves. The `adapter` group is the example: `cli/commands/adapter.ts` and `cli/routes/adapter.ts`.

1. **Spec.** In the family file of `cli/commands`, `defineCommand` from `@tackup/definitions` declares the tag, that the core defines it (`"core"`), the grammar (with `...previewApply` for `--apply`), an optional `decode` that validates the parsed grammar into the request, the write reach, the payload schemas of each slot, an `inverse` for the other half of a pair, and the help: its row in `tack --help`, its description and examples. The write reach decides the mode; the spec type refuses a `files` command without `--apply`, a plan and an applied slot. Add the spec to `coreSpecs` in `cli/commands/core-specs.ts`, in the order its group lists subcommands.
2. **Tree.** A group whose bare command lists is `groupCommand(<the list spec>)` in `cli/commands/command-tree.ts`. When its commands share flags, such as `--project` and `--cwd` of `docs`, declare the group once with `defineGroup` and name it in each spec as `group`: the parent parses the shared flags before or after the subcommand, and each `decode` receives them with the command's own. `cli/commands/docs-specs.ts` is the example. A spec one word deeper than a bare list spec makes that spec the head of a nested group, as `script history`. A group with no bare command, such as `script`, is `parentCommand(<its defineGroup>)` with a `description`; a single top-level command, such as `types`, is `leafCommand(<its spec>)`. `cli/commands/script-specs.ts` is the example.
3. **Use case.** As below, in `features/<folder>`.
4. **Implementation.** In the family file of `cli/routes`, `implement(spec, { run, view })`: `run` receives the decoded request and a context with `stateOptions` and `outcome`, one builder per kinded slot; `view` is a `HumanView` from `cli/human`. Add the command to `coreCommands` in `cli/routes/index.ts`. A run that may address the user target sets `needsHome`.
5. **Help map.** Place `specRow(spec)` in the group of `operationMap` its row names.
6. **Guidance**, as below.

The `Invocation` member, the declaration, the route and the view registry entry derive from the pair; `test/command-builder.unit.test.ts` checks the rest.

## Steps to add a command

These are the steps of a command that is not built with the command builder yet.

All paths are under `apps/cli/src`.

1. **Request.** Add the transport-free request to the `Invocation` union in `cli/commands/model.ts`, with the tag as `_tag`.
2. **Grammar.** Define the command in the family file of its first word in `cli/commands` (`pick.ts`, `state.ts`), building the request with `handle(tag, ...)`, and add it to `cli/commands/command-tree.ts`. Selector flags come from `cli/commands/target-selector.ts`.
3. **Declaration.** Add one row to `commandDeclarations` in `cli/commands/declarations.ts`: the schema of each payload slot it fills (`result`, `plan`, `applied`). The mode follows from the slots: a plan means preview and `--apply`, an applied payload alone an immediate write, a result alone a read. Declare `mode` only where that reading is wrong (`script-run`, `explore`, `init`), and `path` only where the tag's words cannot spell it. `stable: true` marks a command whose payloads are in the stable set of `apps/website/docs/docs/reference/automation.mdx#stable-payloads`; `--version` is stable through its own schema, not through `stable: true`.
4. **Use case.** Put the behaviour in `features/<folder>` and return typed facts and typed failures. A preview-and-apply command runs through `previewOrApply` in `features/writer/recovered-writer.ts`.
5. **Route.** Add the route to the family file in `cli/routes` and spread its table into `cli/routes/index.ts`. It resolves `--cwd`, reads the snapshot, calls the use case and builds the outcome with the builders in `cli/envelope/outcomes.ts`, such as `resultAs(tag)` and `appliedAs(tag)`, which read the payload `kind` from the declaration. A new failure gets its public code in `cli/envelope/errors.ts`.
6. **View.** The host decodes each slot once with the declared schema and hands the view one `Option` per slot (`cli/human/render.ts`). Add a `HumanView<"your-tag">` (`cli/human/human-view.ts`) to a family table and to `humanViews`. A view that declines a payload returns `undefined`, and the generic view shows it. `--json` prints the envelope itself; no view is involved.
7. **Help map.** Add the command to its row in `operationMap` (`cli/human/help-map.ts`) with its mode.
8. **Guidance.** Update the reference page that owns the command in `apps/website/docs/docs/reference`, and the built-in skills, as the `maintain-tack` skill says.

## What fails when a step is missing

| Missing or wrong                                          | Caught by                                                                                                                                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Declaration row                                           | Compiler: `commandDeclarations` `satisfies` a record over every tag                                                                                              |
| Route                                                     | Compiler: `routes` is `RoutesFor<Invocation["_tag"]>`; `test/cli-host-routes.unit.test.ts`                                                                       |
| View                                                      | Compiler: `humanViews` `satisfies HumanViews`, a mapped type over the tags                                                                                       |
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
