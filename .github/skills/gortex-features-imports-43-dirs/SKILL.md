---
name: gortex-features-imports-43-dirs
description: "Work in the features/imports +43 dirs area — 533 symbols across 107 files (57% cohesion)"
---

# features/imports +43 dirs

533 symbols | 107 files | 57% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/commands/list-alias.ts`
- `apps/cli/src/cli/commands/manifest.ts`
- `apps/cli/src/cli/envelope/outcomes.ts`
- `apps/cli/src/cli/envelope/public-outcome.ts`
- `apps/cli/src/cli/explorer/copy-editor.ts`
- `apps/cli/src/cli/explorer/edit.test.ts`
- `apps/cli/src/cli/explorer/editor.ts`
- `apps/cli/src/cli/explorer/profile-editor.ts`
- `apps/cli/src/cli/host/debug-cause.ts`
- `apps/cli/src/cli/host/run.ts`
- `apps/cli/src/cli/human/catalog.ts`
- `apps/cli/src/cli/human/inspection-sources.ts`
- `apps/cli/src/cli/human/plan.ts`
- `apps/cli/src/cli/human/reference-index.ts`
- `apps/cli/src/cli/human/removal-hints.ts`
- `apps/cli/src/cli/human/sync-flags.ts`
- `apps/cli/src/cli/human/sync.ts`
- `apps/cli/src/cli/routes/imports.ts`
- `apps/cli/src/cli/routes/init.ts`
- `apps/cli/src/cli/routes/projects.ts`
- `apps/cli/src/cli/routes/source-add.test.ts`
- `apps/cli/src/cli/routes/source-add.ts`
- `apps/cli/src/cli/routes/sync.ts`
- `apps/cli/src/domain/agents/agent-adapter-schema.ts`
- `apps/cli/src/domain/agents/agent-layout.ts`
- `apps/cli/src/domain/choices/dependency-resolution.ts`
- `apps/cli/src/domain/docs/docs-schema.ts`
- `apps/cli/src/domain/imports/providers/registry.test-support.ts`
- `apps/cli/src/domain/imports/remote-target.ts`
- `apps/cli/src/domain/profiles/portable-source-name.test.ts`
- `apps/cli/src/domain/profiles/profile-delivery.ts`
- `apps/cli/src/domain/projects/project-schema.ts`
- `apps/cli/src/domain/reconciliation/removal-schema.test.ts`
- `apps/cli/src/domain/sources/declaration-facts.test.ts`
- `apps/cli/src/domain/sources/declaration-facts.ts`
- `apps/cli/src/domain/status/status-schema.ts`
- `apps/cli/src/features/choices/builtin-choice.ts`
- `apps/cli/src/features/choices/choice.ts`
- `apps/cli/src/features/choices/pick.ts`
- `apps/cli/src/features/docs/docs.test.ts`
- `apps/cli/src/features/doctor/doctor-observations.ts`
- `apps/cli/src/features/doctor/doctor.test.ts`
- `apps/cli/src/features/guides/authoring-schema.test.ts`
- `apps/cli/src/features/guides/tack-yaml-guide.ts`
- `apps/cli/src/features/imports/import-candidates.ts`
- `apps/cli/src/features/imports/import-discovery.ts`
- `apps/cli/src/features/imports/import-display.ts`
- `apps/cli/src/features/imports/import-hostile.test.ts`
- `apps/cli/src/features/imports/import-inspect.ts`
- `apps/cli/src/features/imports/import-list.test.ts`
- `apps/cli/src/features/imports/import-remove.test.ts`
- `apps/cli/src/features/imports/import-write.test.ts`
- `apps/cli/src/features/imports/import.ts`
- `apps/cli/src/features/projects/project-observation.ts`
- `apps/cli/src/features/projects/project.ts`
- `apps/cli/src/features/reader/icon-lookup.ts`
- `apps/cli/src/features/reconciliation/directory-alias.test.ts`
- `apps/cli/src/features/reconciliation/partial-cause.test.ts`
- `apps/cli/src/features/reconciliation/partial-cause.ts`
- `apps/cli/src/features/reconciliation/reconcile-command.ts`
- `apps/cli/src/features/reconciliation/reconciliation-stale-plan.test.ts`
- `apps/cli/src/features/reconciliation/sources-skill.test.ts`
- `apps/cli/src/features/reconciliation/sync-command.test.ts`
- `apps/cli/src/features/reconciliation/sync-command.ts`
- `apps/cli/src/features/refresh/project-refresh-schema.ts`
- `apps/cli/src/features/refresh/project-refresh-target.test.ts`
- `apps/cli/src/features/refresh/project-refresh.ts`
- `apps/cli/src/features/removal/removal-batch.test.ts`
- `apps/cli/src/features/removal/reset-retry.test.ts`
- `apps/cli/src/features/setup/machine-init.ts`
- `apps/cli/src/features/snapshot/command-snapshot.ts`
- `apps/cli/src/features/sources/catalog.test.ts`
- `apps/cli/src/features/sources/resource-declarations.test.ts`
- `apps/cli/src/features/sources/source-scaffold.ts`
- `apps/cli/src/features/status/status-causes.test.ts`
- `apps/cli/src/features/status/status.ts`
- `apps/cli/src/platform/execution/script-api-adapter.ts`
- `apps/cli/src/platform/git/import-remote.test.ts`
- `apps/cli/src/platform/git/import-remote.ts`
- `apps/cli/src/services/import-remote.ts`
- `apps/cli/src/services/state-store.ts`
- `apps/cli/test/cli-discovery.unit.test.ts`
- `apps/cli/test/payload-descriptions.unit.test.ts`
- `apps/cli/test/support/docs-world.ts`
- `apps/cli/test/support/import-world.ts`
- `apps/cli/test/support/reconciliation.ts`
- `apps/cli/test/support/snapshot-helpers.ts`
- `apps/cli/test/support/state-fixture.ts`
- `apps/website/demo/agent-walkthrough.ts`
- `apps/website/demo/command-history.test.ts`
- `evals/src/docker-backend.test.ts`
- `packages/core/src/script-api.ts`
- `packages/core/test/capability-copies.test.ts`
- `packages/core/test/script.test.ts`
- `packages/core/test/script.types.ts`
- `packages/reader/src/boot.ts`
- `packages/reader/src/engine.ts`
- `packages/reader/src/figures/architecture-map-layout.ts`
- `packages/reader/src/figures/tree-fences.test.ts`
- `packages/reader/src/host.ts`
- `packages/reader/src/icons/catalog.ts`
- `packages/reader/src/icons/collect.ts`
- `packages/reader/src/project-corpus.test.ts`
- `packages/reader/src/source.test.ts`
- `packages/reader/src/source.ts`
- `scripts/guidance-drift.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | flatMap, entries |
| `apps/cli/src/cli/commands/list-alias.ts` | isListAlias, command |
| `apps/cli/src/cli/commands/manifest.ts` | commandPaths, declaration, payloadKindsOf, commandPath, command |
| `apps/cli/src/cli/envelope/outcomes.ts` | sourcesOutcome, sources |
| `apps/cli/src/cli/envelope/public-outcome.ts` | command, E, envelopeFromExit, handlers, A, ... |
| `apps/cli/src/cli/explorer/copy-editor.ts` | openSelectionCopy |
| `apps/cli/src/cli/explorer/edit.test.ts` | docs, name |
| `apps/cli/src/cli/explorer/editor.ts` | loadExplorer, catalog, named, syncOptions, stateOptions, ... |
| `apps/cli/src/cli/explorer/profile-editor.ts` | state, open, destination |
| `apps/cli/src/cli/host/debug-cause.ts` | reportInternalCause |
| `apps/cli/src/cli/host/run.ts` | loadReferences, resolveStateOptions, envelope.onSuccess |
| `apps/cli/src/cli/human/catalog.ts` | report, referencesOf |
| `apps/cli/src/cli/human/inspection-sources.ts` | needsAttention |
| `apps/cli/src/cli/human/plan.ts` | renderPlan, projectsWithSeveralRoots, style, envelope, units, ... |
| `apps/cli/src/cli/human/reference-index.ts` | loadReferenceIndex, envelope, stateOptions |
| `apps/cli/src/cli/human/removal-hints.ts` | except, targets, distinctTargets, results, targetKey, ... |
| `apps/cli/src/cli/human/sync-flags.ts` | noDocs, plan, requiredCapability, includeOptional, source, ... |
| `apps/cli/src/cli/human/sync.ts` | headed, style, projects, envelope, hints, ... |
| `apps/cli/src/cli/routes/imports.ts` | importRoutes.run, stateOptions |
| `apps/cli/src/cli/routes/init.ts` | invocation, stateOptions, init.run |
| `apps/cli/src/cli/routes/projects.ts` | stateOptions, projectRoutes.run |
| `apps/cli/src/cli/routes/source-add.test.ts` | links, payload |
| `apps/cli/src/cli/routes/source-add.ts` | details, invalidConfig, error, definedDetails, scaffoldProblems, ... |
| `apps/cli/src/cli/routes/sync.ts` | applied, prune, stateOptions, afterSync, pruneUnlinkedBuiltIns, ... |
| `apps/cli/src/domain/agents/agent-adapter-schema.ts` | AgentCapability, uniqueCapabilities, capabilities |
| `apps/cli/src/domain/agents/agent-layout.ts` | agentLinkFolders, targets |
| `apps/cli/src/domain/choices/dependency-resolution.ts` | entries, index, catalog, unresolvedDependencyEdges |
| `apps/cli/src/domain/docs/docs-schema.ts` | managedDocsEvidence, records, link, managedDocsLinksOf |
| `apps/cli/src/domain/imports/providers/registry.test-support.ts` | registryProblems, providers |
| `apps/cli/src/domain/imports/remote-target.ts` | RemoteTarget |
| `apps/cli/src/domain/profiles/portable-source-name.test.ts` | catalog, sources |
| `apps/cli/src/domain/profiles/profile-delivery.ts` | results, profileDelivery, adapters, skipped, application, ... |
| `apps/cli/src/domain/projects/project-schema.ts` | projectLifecycle, project |
| `apps/cli/src/domain/reconciliation/removal-schema.test.ts` | project, destinationPath, name, name, removal |
| `apps/cli/src/domain/sources/declaration-facts.test.ts` | Fixture |
| `apps/cli/src/domain/sources/declaration-facts.ts` | loadsNothing, declarations |
| `apps/cli/src/domain/status/status-schema.ts` | StatusImports |
| `apps/cli/src/features/choices/builtin-choice.ts` | requireMutableChoice |
| `apps/cli/src/features/choices/choice.ts` | setChoice |
| `apps/cli/src/features/choices/pick.ts` | requireVisibleExcludes |
| `apps/cli/src/features/docs/docs.test.ts` | conflictsOf, report |
| `apps/cli/src/features/doctor/doctor-observations.ts` | unregistered, identityChecks, firstUnregistered, next, status |
| `apps/cli/src/features/doctor/doctor.test.ts` | home, options, doctorIn |
| `apps/cli/src/features/guides/authoring-schema.test.ts` | withoutImports, subschemas, children, key, parsed, ... |
| `apps/cli/src/features/guides/tack-yaml-guide.ts` | keyTable, described, tackYamlGuide, F, fields, ... |
| `apps/cli/src/features/imports/import-candidates.ts` | AnalysisInput |
| `apps/cli/src/features/imports/import-discovery.ts` | DiscoveredSkillFolder |
| `apps/cli/src/features/imports/import-display.ts` | source, SourceListEntry, sourceLoadsNothing |
| `apps/cli/src/features/imports/import-hostile.test.ts` | limits, world, withLimits |
| `apps/cli/src/features/imports/import-inspect.ts` | inspectImports |
| `apps/cli/src/features/imports/import-list.test.ts` | world, list |
| `apps/cli/src/features/imports/import-remove.test.ts` | world, localOf, reference |
| `apps/cli/src/features/imports/import-write.test.ts` | exists, target |
| `apps/cli/src/features/imports/import.ts` | retypedCommand, mode, location, request |
| `apps/cli/src/features/projects/project-observation.ts` | observeDirectory |
| `apps/cli/src/features/projects/project.ts` | projects, kind, canonicalCwd, resolveContainingRoot, staleRootsFrom, ... |
| `apps/cli/src/features/reader/icon-lookup.ts` | word, matches, lookUpDocsIcons, categories |
| `apps/cli/src/features/reconciliation/directory-alias.test.ts` | options, home, apply, reconcile |
| `apps/cli/src/features/reconciliation/partial-cause.test.ts` | causesOf, blocker |
| `apps/cli/src/features/reconciliation/partial-cause.ts` | applied, plan, sources, PartialCauseCode, resolutions, ... |
| `apps/cli/src/features/reconciliation/reconcile-command.ts` | ReconcileCommandOptions |
| `apps/cli/src/features/reconciliation/reconciliation-stale-plan.test.ts` | outcomesOf, result |
| `apps/cli/src/features/reconciliation/sources-skill.test.ts` | syncUser |
| `apps/cli/src/features/reconciliation/sync-command.test.ts` | plan, plan, linked, causes, mounted, ... |
| `apps/cli/src/features/reconciliation/sync-command.ts` | runSyncCommand.plan, snapshot, planSync, runSyncCommand |
| `apps/cli/src/features/refresh/project-refresh-schema.ts` | ProjectRefreshPlan, ProjectRefreshResult |
| `apps/cli/src/features/refresh/project-refresh-target.test.ts` | cwd, resolveCommonDirectory |
| `apps/cli/src/features/refresh/project-refresh.ts` | removedProjects, root, rootKey, projectName, previousLinks, ... |
| `apps/cli/src/features/removal/removal-batch.test.ts` | target, recording.readLink, World, toPath, options, ... |
| `apps/cli/src/features/removal/reset-retry.test.ts` | settled, settled, options, options |
| `apps/cli/src/features/setup/machine-init.ts` | detection, foundAdapters, runMachineInit |
| `apps/cli/src/features/snapshot/command-snapshot.ts` | readInvocationSnapshot, makeCommandSnapshot |
| `apps/cli/src/features/sources/catalog.test.ts` | catalog, skillEntries |
| `apps/cli/src/features/sources/resource-declarations.test.ts` | resources, Fixture, catalog |
| `apps/cli/src/features/sources/source-scaffold.ts` | plan, name, scaffoldLoadsNothing, keyNamedBy, SourceConfigInvalidError |
| `apps/cli/src/features/status/status-causes.test.ts` | causesOf, overrides |
| `apps/cli/src/features/status/status.ts` | projectCauses, display, report, project, statusPartialCauses, ... |
| `apps/cli/src/platform/execution/script-api-adapter.ts` | parseArguments, ParsedArguments, names, problems, specs, ... |
| `apps/cli/src/platform/git/import-remote.test.ts` | writeFileString, makeTempDirectoryScoped, injected, method |
| `apps/cli/src/platform/git/import-remote.ts` | spawnFailure, authenticationHelp, entry, session.prefetch, args, ... |
| `apps/cli/src/services/import-remote.ts` | ImportLimits, FetchSession, ImportFetchError, ImportRemoteService |
| `apps/cli/src/services/state-store.ts` | StateOptions, readState |
| `apps/cli/test/cli-discovery.unit.test.ts` | commandPath, listAliasParents, command |
| `apps/cli/test/payload-descriptions.unit.test.ts` | schema, descriptionsOf |
| `apps/cli/test/support/docs-world.ts` | DocsWorld, docsEvidence, state, args, syncDocsReport |
| `apps/cli/test/support/import-world.ts` | ImportWorld |
| `apps/cli/test/support/reconciliation.ts` | syncResources, stateOptions, syncDocs, stateOptions, request, ... |
| `apps/cli/test/support/snapshot-helpers.ts` | inspectSourcesWithDeclarations, inspectProjectsAt, options, options, listChoices, ... |
| `apps/cli/test/support/state-fixture.ts` | StateFixture |
| `apps/website/demo/agent-walkthrough.ts` | occurrence, index, command, stepOf |
| `apps/website/demo/command-history.test.ts` | values, initial, memoryStorage |
| `evals/src/docker-backend.test.ts` | options, docker, args |
| `packages/core/src/script-api.ts` | value, options, secrets, unknownFields, unknownKeys, ... |
| `packages/core/test/capability-copies.test.ts` | script.run |
| `packages/core/test/script.test.ts` | script.run |
| `packages/core/test/script.types.ts` | run, dependent.run, input, shellScript.run |
| `packages/reader/src/boot.ts` | readerBoot, options, corpus, documents, input |
| `packages/reader/src/engine.ts` | bodyStream, method, req, apiRequest, req, ... |
| `packages/reader/src/figures/architecture-map-layout.ts` | layoutArchitecture, tiers, bands, model, width |
| `packages/reader/src/figures/tree-fences.test.ts` | element, own, fileTrees, node, props |
| `packages/reader/src/host.ts` | value, specifiersIn, own, value, isNode |
| `packages/reader/src/icons/catalog.ts` | aliasesOf, name |
| `packages/reader/src/icons/collect.ts` | modules, moduleNames, corpusIconNames, names, corpus, ... |
| `packages/reader/src/project-corpus.test.ts` | parses |
| `packages/reader/src/source.test.ts` | node, destinations |
| `packages/reader/src/source.ts` | documentImports, tree, path |
| `scripts/guidance-drift.ts` | known, file, text, scanCodes |

## Entry Points

- `apps/cli/src/cli/host/run.ts::envelope.onSuccess@192`
- `apps/cli/src/features/refresh/project-refresh.ts::runProjectRefreshCommand.plan@527`

## Connected Communities

- **src/figures +40 dirs** (77 cross-edges)
- **features/reconciliation +28 dirs** (13 cross-edges)
- **src/figures +18 dirs** (8 cross-edges)
- **features/imports +19 dirs** (8 cross-edges)
- **evals/src +10 dirs** (6 cross-edges)
- **features/imports +15 dirs** (6 cross-edges)
- **domain/bundles +14 dirs** (6 cross-edges)
- **cli/test +16 dirs** (5 cross-edges)
- **cli/human +17 dirs** (5 cross-edges)
- **cli/explorer · actionLine** (5 cross-edges)
- **cli/test +23 dirs** (4 cross-edges)
- **reader/src +6 dirs** (3 cross-edges)
- **reader/src +15 dirs** (3 cross-edges)
- **cli · PendingChange** (3 cross-edges)
- **cli/explorer +1 dirs · folderSummary** (3 cross-edges)
- **cli/src · appliedAs** (2 cross-edges)
- **cli · withStateCheckpointWriter** (2 cross-edges)
- **cli/test +12 dirs** (2 cross-edges)
- **cli/src · partialWhen** (2 cross-edges)
- **cli · State** (2 cross-edges)
- **reader/src +18 dirs** (2 cross-edges)
- **cli/src · commandLine** (2 cross-edges)
- **cli/src · managedLinkDestinationPath** (2 cross-edges)
- **cli/src · docsSyncPart** (1 cross-edges)
- **platform/execution · jsonProblem** (1 cross-edges)
- **cli/src · createPublicEnvelope** (1 cross-edges)
- **cli · toJson** (1 cross-edges)
- **cli/src · ownershipIssues** (1 cross-edges)
- **reader/src +1 dirs · route** (1 cross-edges)
- **cli · editor.apply** (1 cross-edges)
- **imports/providers +4 dirs** (1 cross-edges)
- **scripts +10 dirs** (1 cross-edges)
- **cli/src · push** (1 cross-edges)
- **. +6 dirs · matchAll** (1 cross-edges)
- **cli · runtimeFixture** (1 cross-edges)
- **cli/src · deliversKind** (1 cross-edges)
- **reader/src · DocumentIndex** (1 cross-edges)
- **features/profiles +7 dirs** (1 cross-edges)
- **reader/src +5 dirs · findIndex** (1 cross-edges)
- **src/icons · iconElements** (1 cross-edges)
- **src/features · bareSelectionRefusal** (1 cross-edges)
- **platform/execution +1 dirs · argumentProblems** (1 cross-edges)
- **src/authoring · checkDocumentComponents** (1 cross-edges)
- **features/projects · withCheckoutHint** (1 cross-edges)
- **cli/test +2 dirs** (1 cross-edges)
- **cli/src · recordAfter** (1 cross-edges)
- **cli/src · namedSources** (1 cross-edges)
- **domain/choices** (1 cross-edges)
- **cli · initialExplorerState** (1 cross-edges)
- **cli/host · redactedCommandName** (1 cross-edges)
- **cli/src · scriptRoutes.run** (1 cross-edges)
- **cli/src · withCommandWriter** (1 cross-edges)
- **cli/src · joinCanonicalPath** (1 cross-edges)
- **cli/src · walkSkips** (1 cross-edges)
- **cli/src · fittingBody** (1 cross-edges)
- **cli/human +2 dirs · match** (1 cross-edges)
- **cli/src · allowedProtocolsFor** (1 cross-edges)
- **cli/routes · routeOutcome** (1 cross-edges)
- **cli · parseInvocation** (1 cross-edges)
- **core/src · defaultProblems** (1 cross-edges)
- **cli/routes +7 dirs** (1 cross-edges)
- **domain/profiles** (1 cross-edges)
- **cli/src · stagedState** (1 cross-edges)
- **cli/human · expectViewContract** (1 cross-edges)
- **cli/src · applyLinkChanges** (1 cross-edges)
- **cli · Invocation** (1 cross-edges)
- **features/projects · activeProjects** (1 cross-edges)
- **cli · doctor.run** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-784")
explore(operation:"context", task:"understand features/imports +43 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"apps/cli/src/cli/host/run.ts::envelope.onSuccess@192"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
