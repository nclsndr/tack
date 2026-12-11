---
name: gortex-src-figures-40-dirs
description: "Work in the src/figures +40 dirs area — 1333 symbols across 139 files (65% cohesion)"
---

# src/figures +40 dirs

1333 symbols | 139 files | 65% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/commands/adapter.ts`
- `apps/cli/src/cli/commands/flag-utils.ts`
- `apps/cli/src/cli/envelope/outcomes.ts`
- `apps/cli/src/cli/explorer/activity.ts`
- `apps/cli/src/cli/explorer/copy-editor.ts`
- `apps/cli/src/cli/explorer/destinations.test.ts`
- `apps/cli/src/cli/explorer/editor.test.ts`
- `apps/cli/src/cli/explorer/entries.ts`
- `apps/cli/src/cli/human/import-views.ts`
- `apps/cli/src/cli/human/inspection-support.ts`
- `apps/cli/src/cli/human/mutation-views.test.ts`
- `apps/cli/src/cli/human/mutation-views.ts`
- `apps/cli/src/cli/human/profile-bundle.ts`
- `apps/cli/src/cli/human/profile-copy.ts`
- `apps/cli/src/cli/human/profile.ts`
- `apps/cli/src/cli/human/removal-rows.ts`
- `apps/cli/src/cli/human/removal-views.ts`
- `apps/cli/src/cli/human/text.ts`
- `apps/cli/src/cli/routes/docs-reader.ts`
- `apps/cli/src/cli/routes/imports.test.ts`
- `apps/cli/src/cli/routes/pick.test.ts`
- `apps/cli/src/cli/routes/script.ts`
- `apps/cli/src/cli/routes/sources.ts`
- `apps/cli/src/domain/bundles/bundle-codec.test.ts`
- `apps/cli/src/domain/bundles/bundle-codec.ts`
- `apps/cli/src/domain/bundles/bundle-registration.ts`
- `apps/cli/src/domain/bundles/bundle-schema.ts`
- `apps/cli/src/domain/identity/portable.ts`
- `apps/cli/src/domain/profiles/profile-policy.ts`
- `apps/cli/src/domain/profiles/profile-resolution.ts`
- `apps/cli/src/domain/sources/catalog-report.ts`
- `apps/cli/src/features/check/documentation.ts`
- `apps/cli/src/features/choices/choice.ts`
- `apps/cli/src/features/doctor/doctor-observations.ts`
- `apps/cli/src/features/execution/execution.ts`
- `apps/cli/src/features/guides/tack-yaml-guide.test.ts`
- `apps/cli/src/features/imports/import-discovery.test.ts`
- `apps/cli/src/features/imports/import-display.ts`
- `apps/cli/src/features/imports/import.ts`
- `apps/cli/src/features/profiles/profile-copy.ts`
- `apps/cli/src/features/projects/project-targets.test.ts`
- `apps/cli/src/features/projects/project.ts`
- `apps/cli/src/features/reader/figure-check.ts`
- `apps/cli/src/features/reader/search.ts`
- `apps/cli/src/features/reconciliation/partial-cause.ts`
- `apps/cli/src/features/reconciliation/reconciliation-application.ts`
- `apps/cli/src/features/reconciliation/reconciliation-stale-plan.test.ts`
- `apps/cli/src/features/reconciliation/reconciliation.test.ts`
- `apps/cli/src/features/reconciliation/reconciliation.ts`
- `apps/cli/src/features/reconciliation/sources-skill.ts`
- `apps/cli/src/features/refresh/project-refresh.test.ts`
- `apps/cli/src/features/removal/removal-plan-scope.test.ts`
- `apps/cli/src/features/setup/machine-init.ts`
- `apps/cli/src/features/sources/catalog.test.ts`
- `apps/cli/src/features/sources/resource-declarations.ts`
- `apps/cli/src/features/sources/source-check.test.ts`
- `apps/cli/src/features/sources/source.ts`
- `apps/cli/src/features/status/status-agreement.test.ts`
- `apps/cli/src/features/status/status.ts`
- `apps/cli/src/platform/execution/supervisor.test.ts`
- `apps/cli/src/platform/process/main-runtime.test.ts`
- `apps/cli/test/builtin-skill-guidance.repo.test.ts`
- `apps/cli/test/check-paths.host.test.ts`
- `apps/cli/test/cli-parser.unit.test.ts`
- `apps/cli/test/cli-partial-causes.host.test.ts`
- `apps/cli/test/human-references.host.test.ts`
- `apps/cli/test/human-text.unit.test.ts`
- `apps/cli/test/import-display.host.test.ts`
- `apps/cli/test/import-output.host.test.ts`
- `apps/cli/test/import-sync.host.test.ts`
- `apps/cli/test/profile-bundle-projection.host.test.ts`
- `apps/cli/test/profile-check-cli.host.test.ts`
- `apps/cli/test/reader-shutdown.system.test.ts`
- `apps/cli/test/support/fake-git.ts`
- `apps/cli/test/version-lockstep.repo.test.ts`
- `apps/website/components/features-page/features-page.tsx`
- `apps/website/components/features-page/figures.tsx`
- `apps/website/components/features-page/markdown.ts`
- `apps/website/components/landing/ansi.ts`
- `apps/website/components/landing/demo-agent.tsx`
- `apps/website/components/landing/demo-links.tsx`
- `apps/website/components/landing/hero-field.tsx`
- `apps/website/components/landing/hero-intro.tsx`
- `apps/website/components/landing/landing.tsx`
- `apps/website/components/landing/markdown.ts`
- `apps/website/components/llms-txt.ts`
- `apps/website/components/site.ts`
- `apps/website/demo/agent-screen.ts`
- `apps/website/demo/agent-walkthrough.ts`
- `apps/website/demo/link-arcs.test.ts`
- `apps/website/demo/link-arcs.ts`
- `apps/website/demo/link-field.ts`
- `apps/website/demo/scroll-follow.test.ts`
- `apps/website/demo/scroll-follow.ts`
- `apps/website/demo/workspace-focus.test.ts`
- `apps/website/docs/features.tsx`
- `apps/website/docs/index.tsx`
- `packages/core/src/script-api.ts`
- `packages/core/test/script.test.ts`
- `packages/core/test/script.types.ts`
- `packages/harness/src/prompts/evals.ts`
- `packages/reader/src/api.ts`
- `packages/reader/src/authoring/components.tsx`
- `packages/reader/src/figures/architecture-map-layout.ts`
- `packages/reader/src/figures/architecture-map-model.test.ts`
- `packages/reader/src/figures/architecture-map-model.ts`
- `packages/reader/src/figures/architecture-map.browser.test.ts`
- `packages/reader/src/figures/architecture-map.tsx`
- `packages/reader/src/figures/authored-model.ts`
- `packages/reader/src/figures/cases.ts`
- `packages/reader/src/figures/check.ts`
- `packages/reader/src/figures/curves.ts`
- `packages/reader/src/figures/figure.tsx`
- `packages/reader/src/figures/file-tree-layout.ts`
- `packages/reader/src/figures/file-tree-model.test.ts`
- `packages/reader/src/figures/file-tree-model.ts`
- `packages/reader/src/figures/file-tree.browser.test.ts`
- `packages/reader/src/figures/file-tree.tsx`
- `packages/reader/src/figures/frame.tsx`
- `packages/reader/src/figures/kit.tsx`
- `packages/reader/src/figures/layout-engine.ts`
- `packages/reader/src/figures/panel.tsx`
- `packages/reader/src/figures/reference.ts`
- `packages/reader/src/figures/schema-layout.test.ts`
- `packages/reader/src/figures/schema-layout.ts`
- `packages/reader/src/figures/schema-model.ts`
- `packages/reader/src/figures/schema.tsx`
- `packages/reader/src/figures/system-layout.test.ts`
- `packages/reader/src/figures/system-layout.ts`
- `packages/reader/src/figures/system-model.ts`
- `packages/reader/src/figures/system.browser.test.ts`
- `packages/reader/src/figures/system.tsx`
- `packages/reader/src/project-header.tsx`
- `packages/reader/src/runtime.tsx`
- `packages/reader/src/server.test.ts`
- `packages/reader/src/source.ts`
- `packages/reader/src/types.ts`
- `scripts/guidance-drift.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | reduce, at, map |
| `apps/cli/src/cli/commands/adapter.ts` | description, repeatableAdapterFlag |
| `apps/cli/src/cli/commands/flag-utils.ts` | description, name, booleanFlag |
| `apps/cli/src/cli/envelope/outcomes.ts` | syncWarnings, docs |
| `apps/cli/src/cli/explorer/activity.ts` | scope, scopeKey |
| `apps/cli/src/cli/explorer/copy-editor.ts` | pending, editor.preview, next, linesFor, pending |
| `apps/cli/src/cli/explorer/destinations.test.ts` | cwd, copies |
| `apps/cli/src/cli/explorer/editor.test.ts` | name, note, stateLine, edited, width, ... |
| `apps/cli/src/cli/explorer/entries.ts` | destinations, edited, stateWidth, editing, explorerEntries, ... |
| `apps/cli/src/cli/human/import-views.ts` | rows, mark, style, receiving, local, ... |
| `apps/cli/src/cli/human/inspection-support.ts` | entries, style, entryLines, heads |
| `apps/cli/src/cli/human/mutation-views.test.ts` | entries, deliveryOf, units |
| `apps/cli/src/cli/human/mutation-views.ts` | factLines, facts, labelWidth, style, allFacts |
| `apps/cli/src/cli/human/profile-bundle.ts` | manifest, inventoryLines |
| `apps/cli/src/cli/human/profile-copy.ts` | envelope, style, renderProfileAdopt, plan, payloads |
| `apps/cli/src/cli/human/profile.ts` | skipped, members, base, labels, targets, ... |
| `apps/cli/src/cli/human/removal-rows.ts` | phrasesOf, applied, targetSummaryLines, plan, tallyLabel, ... |
| `apps/cli/src/cli/human/removal-views.ts` | project, changeCount, projectBlocks, style, names |
| `apps/cli/src/cli/human/text.ts` | options, floor, total, floors, floorsOf, ... |
| `apps/cli/src/cli/routes/docs-reader.ts` | stateOptions, docsReaderRoutes.run, invocation |
| `apps/cli/src/cli/routes/imports.test.ts` | codes, outcome |
| `apps/cli/src/cli/routes/pick.test.ts` | userPicks, options |
| `apps/cli/src/cli/routes/script.ts` | invocation, stateOptions, invocation, scriptRoutes.run, stateOptions, ... |
| `apps/cli/src/cli/routes/sources.ts` | catalog.run, invocation, stateOptions, sourceRoutes.run, stateOptions |
| `apps/cli/src/domain/bundles/bundle-codec.test.ts` | factsOf, files |
| `apps/cli/src/domain/bundles/bundle-codec.ts` | bytes, bundleDigest |
| `apps/cli/src/domain/bundles/bundle-registration.ts` | message, identityRefusal, bundleRegistrations, bundleSourceLabel, manifest, ... |
| `apps/cli/src/domain/bundles/bundle-schema.ts` | BundleManifest |
| `apps/cli/src/domain/identity/portable.ts` | concatBytes, chunks, joined |
| `apps/cli/src/domain/profiles/profile-policy.ts` | builtinProfileSourceIds, catalog |
| `apps/cli/src/domain/profiles/profile-resolution.ts` | field, builtinSources, catalog, address, sourceId, ... |
| `apps/cli/src/domain/sources/catalog-report.ts` | scope, catalogReport, issues, catalog |
| `apps/cli/src/features/check/documentation.ts` | file, figureDetector.inspect |
| `apps/cli/src/features/choices/choice.ts` | withChoice, namespace, state, choices |
| `apps/cli/src/features/doctor/doctor-observations.ts` | missing, staging, display, findings, next, ... |
| `apps/cli/src/features/execution/execution.ts` | clearScriptHistory, listScriptHistory, showScriptHistory |
| `apps/cli/src/features/guides/tack-yaml-guide.test.ts` | schema, entryMessage, schemaMessage, kind |
| `apps/cli/src/features/imports/import-discovery.test.ts` | found, paths, options |
| `apps/cli/src/features/imports/import-display.ts` | listSources, resolveCatalogWithImports |
| `apps/cli/src/features/imports/import.ts` | fixOf, candidates, request, selectCandidates, rejection, ... |
| `apps/cli/src/features/profiles/profile-copy.ts` | resolution, unresolvedChoices, unresolvedIdentities |
| `apps/cli/src/features/projects/project-targets.test.ts` | userTarget, home |
| `apps/cli/src/features/projects/project.ts` | predicate, pendingTargets, pendingRemovals |
| `apps/cli/src/features/reader/figure-check.ts` | checkDocsFigures |
| `apps/cli/src/features/reader/search.ts` | searchReader |
| `apps/cli/src/features/reconciliation/partial-cause.ts` | unitCauses, conflict, subject, selectionRootCauses, conflictSubject, ... |
| `apps/cli/src/features/reconciliation/reconciliation-application.ts` | attemptFileSystem, effect, A |
| `apps/cli/src/features/reconciliation/reconciliation-stale-plan.test.ts` | failure |
| `apps/cli/src/features/reconciliation/reconciliation.test.ts` | names, unit |
| `apps/cli/src/features/reconciliation/reconciliation.ts` | input, plannerInputCore |
| `apps/cli/src/features/reconciliation/sources-skill.ts` | linked, leftToUser, selected, linkedSourceIds |
| `apps/cli/src/features/refresh/project-refresh.test.ts` | git.listWorktrees, cwd |
| `apps/cli/src/features/removal/removal-plan-scope.test.ts` | scope, planned |
| `apps/cli/src/features/setup/machine-init.ts` | detectAgents, home, agentsFoundIn |
| `apps/cli/src/features/sources/catalog.test.ts` | names, catalog |
| `apps/cli/src/features/sources/resource-declarations.ts` | kind, decodeEntry, decodeFolderEntry, decodeScriptEntry, candidate |
| `apps/cli/src/features/sources/source-check.test.ts` | report, findingsOf |
| `apps/cli/src/features/sources/source.ts` | candidates, resolveSourceLabels, inspections |
| `apps/cli/src/features/status/status-agreement.test.ts` | nonMatching, report |
| `apps/cli/src/features/status/status.ts` | destinations, destinationCauses, byState |
| `apps/cli/src/platform/execution/supervisor.test.ts` | logs, pidsIn, label |
| `apps/cli/src/platform/process/main-runtime.test.ts` | listenersOf |
| `apps/cli/test/builtin-skill-guidance.repo.test.ts` | undocumentedCommands, commandPaths, text |
| `apps/cli/test/check-paths.host.test.ts` | fs.stat, input |
| `apps/cli/test/cli-parser.unit.test.ts` | rows, Rows, Row, labelled |
| `apps/cli/test/cli-partial-causes.host.test.ts` | envelope, codes |
| `apps/cli/test/human-references.host.test.ts` | arguments_, tack |
| `apps/cli/test/human-text.unit.test.ts` | lines, widest |
| `apps/cli/test/import-display.host.test.ts` | tack, arguments_ |
| `apps/cli/test/import-output.host.test.ts` | flags, name |
| `apps/cli/test/import-sync.host.test.ts` | syncRows, world, name, run, units |
| `apps/cli/test/profile-bundle-projection.host.test.ts` | files, entries, tamper, Archive, _identity, ... |
| `apps/cli/test/profile-check-cli.host.test.ts` | args, run |
| `apps/cli/test/reader-shutdown.system.test.ts` | reader, cached, state, temporary, projects, ... |
| `apps/cli/test/support/fake-git.ts` | listWorktrees, cwd |
| `apps/cli/test/version-lockstep.repo.test.ts` | version, uniform |
| `apps/website/components/features-page/features-page.tsx` | FeaturesPage |
| `apps/website/components/features-page/figures.tsx` | ProjectFigure, parts, SourceFigure, LinkFigure, AgentsFigure, ... |
| `apps/website/components/features-page/markdown.ts` | featuresMarkdown |
| `apps/website/components/landing/ansi.ts` | text, parseAnsi, pieces |
| `apps/website/components/landing/demo-agent.tsx` | counted, Reply, summary, AgentScreen, Span, ... |
| `apps/website/components/landing/demo-links.tsx` | LinkState |
| `apps/website/components/landing/hero-field.tsx` | step, height, marks, firstOf, run, ... |
| `apps/website/components/landing/hero-intro.tsx` | IntroFallback, lines, words, next, HeroHeadline |
| `apps/website/components/landing/landing.tsx` | Footer, Hero, Questions, Landing, Closing |
| `apps/website/components/landing/markdown.ts` | landingMarkdown, walkthrough, answers, parts, metaphor |
| `apps/website/components/llms-txt.ts` | llmsTxt |
| `apps/website/components/site.ts` | siteUrl, path |
| `apps/website/demo/agent-screen.ts` | count, running, toolSummary |
| `apps/website/demo/agent-walkthrough.ts` | done, resumeStep |
| `apps/website/demo/link-arcs.test.ts` | radius, mark |
| `apps/website/demo/link-arcs.ts` | rank, placed, layoutArcs, marks, sector, ... |
| `apps/website/demo/link-field.ts` | nextLinkField, home, FieldRow, edges, rowKeys, ... |
| `apps/website/demo/scroll-follow.test.ts` | events, run |
| `apps/website/demo/scroll-follow.ts` | unseenLabel, count |
| `apps/website/demo/workspace-focus.test.ts` | run, events |
| `apps/website/docs/features.tsx` | Features |
| `apps/website/docs/index.tsx` | Index |
| `packages/core/src/script-api.ts` | word, closest, known |
| `packages/core/test/script.test.ts` | script.run |
| `packages/core/test/script.types.ts` | unknownInputShell.run |
| `packages/harness/src/prompts/evals.ts` | environmentPrompt |
| `packages/reader/src/api.ts` | corpusRevision, documents, issues |
| `packages/reader/src/authoring/components.tsx` | setReadable, root, Tabs, readable, tabs, ... |
| `packages/reader/src/figures/architecture-map-layout.ts` | rowsOf, uses, widths, tier, lines, ... |
| `packages/reader/src/figures/architecture-map-model.test.ts` | props, id, lines, area |
| `packages/reader/src/figures/architecture-map-model.ts` | labelOf, bundle, model, model, direction, ... |
| `packages/reader/src/figures/architecture-map.browser.test.ts` | id, tier, links, value, element, ... |
| `packages/reader/src/figures/architecture-map.tsx` | tintOf, ArchitectureDrawing, ids, cases, bundled, ... |
| `packages/reader/src/figures/authored-model.ts` | model, AuthoredBand, AuthoredModel, label, centre, ... |
| `packages/reader/src/figures/cases.ts` | FigureCase |
| `packages/reader/src/figures/check.ts` | uncheckedText, figures, figureReportLines, documents, relativeTo, ... |
| `packages/reader/src/figures/curves.ts` | step, at, centred, count |
| `packages/reader/src/figures/figure.tsx` | lens, replay, inkOf, label, curves, ... |
| `packages/reader/src/figures/file-tree-layout.ts` | rowText, entry |
| `packages/reader/src/figures/file-tree-model.test.ts` | ids, model |
| `packages/reader/src/figures/file-tree-model.ts` | model, entryText, marks, path, step, ... |
| `packages/reader/src/figures/file-tree.browser.test.ts` | arrows |
| `packages/reader/src/figures/file-tree.tsx` | lit, tempOf, focus, labelOf, labelOf, ... |
| `packages/reader/src/figures/frame.tsx` | toggleCase, step, preview, groups, state, ... |
| `packages/reader/src/figures/kit.tsx` | KitLinkLabel, at, top, KitCurveKind, labelY, ... |
| `packages/reader/src/figures/layout-engine.ts` | graph, LayoutEngine, layout |
| `packages/reader/src/figures/panel.tsx` | PinChips, DetailPanel, step, active, labelOf, ... |
| `packages/reader/src/figures/reference.ts` | figureReference, index, PropDoc, pagePath, table, ... |
| `packages/reader/src/figures/schema-layout.test.ts` | y, near, table, size, name, ... |
| `packages/reader/src/figures/schema-layout.ts` | columns, cost, move, lists, layered, ... |
| `packages/reader/src/figures/schema-model.ts` | SchemaFocus, SchemaProps, SchemaEnd, schemaPlaceLabel, relation, ... |
| `packages/reader/src/figures/schema.tsx` | model, name, curves, model, pinned, ... |
| `packages/reader/src/figures/system-layout.test.ts` | layer, id, row |
| `packages/reader/src/figures/system-layout.ts` | label, direction, group, longest, systemLabelLines, ... |
| `packages/reader/src/figures/system-model.ts` | model, SystemCase, id, parts, out, ... |
| `packages/reader/src/figures/system.browser.test.ts` | link, id, found |
| `packages/reader/src/figures/system.tsx` | focusId, kind, read, group, rest, ... |
| `packages/reader/src/project-header.tsx` | IssueNotice, entries |
| `packages/reader/src/runtime.tsx` | SourceTools |
| `packages/reader/src/server.test.ts` | corpus, titles, Corpus |
| `packages/reader/src/source.ts` | tree, usedAsData, blockId, input, path, ... |
| `packages/reader/src/types.ts` | SourceReference |
| `scripts/guidance-drift.ts` | hits, describeDrift |

## Entry Points

- `packages/reader/src/figures/figure.tsx::AuthoredDrawing`
- `packages/reader/src/figures/architecture-map.tsx::ArchitectureDrawing`
- `packages/reader/src/figures/schema.tsx::Schema`
- `apps/cli/src/cli/human/profile.ts::renderProfileApply`
- `packages/reader/src/figures/system.tsx::System`

## Connected Communities

- **features/imports +43 dirs** (86 cross-edges)
- **cli/human +17 dirs** (50 cross-edges)
- **features/imports +19 dirs** (45 cross-edges)
- **src/figures +18 dirs** (39 cross-edges)
- **cli/test +23 dirs** (36 cross-edges)
- **features/reconciliation +28 dirs** (30 cross-edges)
- **domain/bundles +14 dirs** (26 cross-edges)
- **features/imports +15 dirs** (18 cross-edges)
- **src/figures +2 dirs** (16 cross-edges)
- **reader/src +6 dirs** (15 cross-edges)
- **reader/src +5 dirs · from** (13 cross-edges)
- **cli/test +16 dirs** (9 cross-edges)
- **features/imports +8 dirs** (9 cross-edges)
- **cli/test +10 dirs** (8 cross-edges)
- **cli/test +12 dirs** (7 cross-edges)
- **src/figures · route** (6 cross-edges)
- **reader/src +5 dirs · findIndex** (6 cross-edges)
- **cli/src · linksCheck** (5 cross-edges)
- **src/figures · labelSpot** (5 cross-edges)
- **reader/src +18 dirs** (4 cross-edges)
- **reader/src +15 dirs** (4 cross-edges)
- **. +6 dirs · matchAll** (4 cross-edges)
- **features/profiles +7 dirs** (4 cross-edges)
- **website/components · settle** (3 cross-edges)
- **cli/human · outcomePhrases** (3 cross-edges)
- **cli/explorer +1 dirs · folderSummary** (3 cross-edges)
- **src/figures +3 dirs · querySelector** (3 cross-edges)
- **reader/src · readableNode** (3 cross-edges)
- **cli/src · join** (3 cross-edges)
- **website · homeRelative** (3 cross-edges)
- **cli/test +7 dirs** (2 cross-edges)
- **src/figures · useEngineLayout** (2 cross-edges)
- **imports/providers +4 dirs** (2 cross-edges)
- **. +4 dirs** (2 cross-edges)
- **cli/src · resolveDestinationSource** (2 cross-edges)
- **src/figures · togglePin** (2 cross-edges)
- **cli · makeStyle** (2 cross-edges)
- **scripts +10 dirs** (2 cross-edges)
- **src/figures · schemaRelationCurves** (2 cross-edges)
- **cli/src · commandLine** (2 cross-edges)
- **cli/explorer · activityText** (2 cross-edges)
- **reader/src · useVisualState** (1 cross-edges)
- **reader/src +1 dirs · readSettings** (1 cross-edges)
- **evals/src +10 dirs** (1 cross-edges)
- **website/demo · streamedText** (1 cross-edges)
- **cli/src · syncPlanPayload** (1 cross-edges)
- **features/imports · discoverSkillFolders** (1 cross-edges)
- **cli/src · argvLine** (1 cross-edges)
- **src/figures · placed** (1 cross-edges)
- **. +6 dirs · record** (1 cross-edges)
- **cli/src · fittingBody** (1 cross-edges)
- **src/figures · treeFences** (1 cross-edges)
- **cli/src · partialWhen** (1 cross-edges)
- **cli/envelope · messageOf** (1 cross-edges)
- **src/figures · readDrawing** (1 cross-edges)
- **reader/src · Callout** (1 cross-edges)
- **src/figures · systemLinkCurves** (1 cross-edges)
- **src/figures · layoutFileTree** (1 cross-edges)
- **domain/bundles +1 dirs · packTar** (1 cross-edges)
- **reader/src · Walkthrough** (1 cross-edges)
- **website · ReinsFrame** (1 cross-edges)
- **src/domain · isLinkableKind** (1 cross-edges)
- **cli/src · applicationOf** (1 cross-edges)
- **reader/src · counted** (1 cross-edges)
- **cli · stepKey** (1 cross-edges)
- **src/figures · walk** (1 cross-edges)
- **src/figures +3 dirs · dispatchEvent** (1 cross-edges)
- **cli/src · docsWarnings** (1 cross-edges)
- **cli · editor.apply** (1 cross-edges)
- **cli/test · json · committed-links.host.test** (1 cross-edges)
- **src/authoring · isTab** (1 cross-edges)
- **domain/sources · catalogResource** (1 cross-edges)
- **domain/profiles** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-785")
explore(operation:"context", task:"understand src/figures +40 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"packages/reader/src/figures/figure.tsx::AuthoredDrawing"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
