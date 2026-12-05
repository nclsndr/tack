---
name: gortex-cli-human-17-dirs
description: "Work in the cli/human +17 dirs area — 965 symbols across 63 files (82% cohesion)"
---

# cli/human +17 dirs

965 symbols | 63 files | 82% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/envelope/collision-hints.ts`
- `apps/cli/src/cli/envelope/public-outcome.ts`
- `apps/cli/src/cli/explorer/entries.ts`
- `apps/cli/src/cli/human/catalog.ts`
- `apps/cli/src/cli/human/check.ts`
- `apps/cli/src/cli/human/doctor.ts`
- `apps/cli/src/cli/human/explore.ts`
- `apps/cli/src/cli/human/frame.ts`
- `apps/cli/src/cli/human/guide.ts`
- `apps/cli/src/cli/human/hand-made.ts`
- `apps/cli/src/cli/human/help.ts`
- `apps/cli/src/cli/human/human-view.ts`
- `apps/cli/src/cli/human/human.test-support.ts`
- `apps/cli/src/cli/human/import-views.test.ts`
- `apps/cli/src/cli/human/import-views.ts`
- `apps/cli/src/cli/human/init.ts`
- `apps/cli/src/cli/human/inspection-sources.ts`
- `apps/cli/src/cli/human/inspection-support.ts`
- `apps/cli/src/cli/human/inspection-views.test.ts`
- `apps/cli/src/cli/human/mutation-views.ts`
- `apps/cli/src/cli/human/plan.ts`
- `apps/cli/src/cli/human/profile-bundle.ts`
- `apps/cli/src/cli/human/profile-copy.ts`
- `apps/cli/src/cli/human/profile.ts`
- `apps/cli/src/cli/human/removal-rows.ts`
- `apps/cli/src/cli/human/removal-views.test.ts`
- `apps/cli/src/cli/human/removal-views.ts`
- `apps/cli/src/cli/human/run-history.ts`
- `apps/cli/src/cli/human/run-icons.ts`
- `apps/cli/src/cli/human/run-reader.ts`
- `apps/cli/src/cli/human/run-script.ts`
- `apps/cli/src/cli/human/run-text.ts`
- `apps/cli/src/cli/human/script-show.ts`
- `apps/cli/src/cli/human/source-authoring.ts`
- `apps/cli/src/cli/human/status.ts`
- `apps/cli/src/cli/human/style.ts`
- `apps/cli/src/cli/human/sync.ts`
- `apps/cli/src/cli/human/text.ts`
- `apps/cli/src/cli/human/types-view.ts`
- `apps/cli/src/cli/human/upgrade.ts`
- `apps/cli/src/cli/human/version.ts`
- `apps/cli/src/cli/human/view.test.ts`
- `apps/cli/src/cli/human/view.ts`
- `apps/cli/src/domain/docs/docs-schema.ts`
- `apps/cli/src/domain/identity/ordering.test.ts`
- `apps/cli/src/domain/imports/import-schema.ts`
- `apps/cli/src/domain/links/pending-removal-schema.ts`
- `apps/cli/src/domain/reconciliation/dropped-intent-schema.ts`
- `apps/cli/src/domain/reconciliation/reconciliation-schema.ts`
- `apps/cli/src/domain/reconciliation/removal-schema.ts`
- `apps/cli/src/domain/sources/catalog-report.test.ts`
- `apps/cli/src/domain/sources/catalog-report.ts`
- `apps/cli/src/domain/status/status-schema.ts`
- `apps/cli/src/features/docs/docs-links.ts`
- `apps/cli/src/features/doctor/doctor-observations.test.ts`
- `apps/cli/src/features/reconciliation/agent.ts`
- `apps/cli/src/features/reconciliation/reconciliation.ts`
- `apps/cli/src/features/refresh/project-refresh-schema.ts`
- `apps/cli/src/features/status/status-causes.test.ts`
- `apps/cli/test/execution-cli.system.test.ts`
- `apps/cli/test/machine-init.host.test.ts`
- `apps/website/components/llms-txt.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | size, codePointAt |
| `apps/cli/src/cli/envelope/collision-hints.ts` | reference, diagnostics, userExcludeCommands, decodeUserLinkedExclude |
| `apps/cli/src/cli/envelope/public-outcome.ts` | envelope, PublicEnvelope, exitCodeForEnvelope |
| `apps/cli/src/cli/explorer/entries.ts` | report |
| `apps/cli/src/cli/human/catalog.ts` | style, resourceCountText, count, ImportedSkill, resource, ... |
| `apps/cli/src/cli/human/check.ts` | style, report, envelope, renderCheck |
| `apps/cli/src/cli/human/doctor.ts` | commands, quiet, checkLines, renderDoctor, markOf, ... |
| `apps/cli/src/cli/human/explore.ts` | _envelope, style, renderExplore |
| `apps/cli/src/cli/human/frame.ts` | envelope, style, parts, frameView |
| `apps/cli/src/cli/human/guide.ts` | readAllLines, envelope, renderGuide, style, style, ... |
| `apps/cli/src/cli/human/hand-made.ts` | entries, style, handMadeLines |
| `apps/cli/src/cli/human/help.ts` | help, flag, noteBlocks, help, ownFlags, ... |
| `apps/cli/src/cli/human/human-view.ts` | HumanView |
| `apps/cli/src/cli/human/human.test-support.ts` | commands, style.hint |
| `apps/cli/src/cli/human/import-views.test.ts` | plan, overrides |
| `apps/cli/src/cli/human/import-views.ts` | target, previewView, style, destinationLines, summary, ... |
| `apps/cli/src/cli/human/init.ts` | work, renderInit, created, style, removed, ... |
| `apps/cli/src/cli/human/inspection-sources.ts` | status, rows, style, rootMark, sourceEntry, ... |
| `apps/cli/src/cli/human/inspection-support.ts` | Tag, indent, style, parts, text, ... |
| `apps/cli/src/cli/human/inspection-views.test.ts` | envelope, envelopeOf, Captured, name |
| `apps/cli/src/cli/human/mutation-views.ts` | unique, own, Tag, payloads, style, ... |
| `apps/cli/src/cli/human/plan.ts` | parts, style, appliedStatement, unit, attentionOf, ... |
| `apps/cli/src/cli/human/profile-bundle.ts` | plan, renderBundleInspection, envelope, renderBundleExport, style, ... |
| `apps/cli/src/cli/human/profile-copy.ts` | plan, style, envelope, renderProfileSave, payloads |
| `apps/cli/src/cli/human/profile.ts` | plan, applied, decodeDelivery, decoded, deliverySections, ... |
| `apps/cli/src/cli/human/removal-rows.ts` | verb, style, pending, text, applied, ... |
| `apps/cli/src/cli/human/removal-views.test.ts` | appliedOutcomeOf, adapter, action, target, name, ... |
| `apps/cli/src/cli/human/removal-views.ts` | refreshCleanupBlocks, attachments, style, row, details, ... |
| `apps/cli/src/cli/human/run-history.ts` | outcomeCell, style, payloads, code, value, ... |
| `apps/cli/src/cli/human/run-icons.ts` | lookup, envelope, style, docsIconsView |
| `apps/cli/src/cli/human/run-reader.ts` | style, started, reference, bullet, resource, ... |
| `apps/cli/src/cli/human/run-script.ts` | historyStatus, payloads, style, classification, result, ... |
| `apps/cli/src/cli/human/run-text.ts` | options, pretty, iso, isRunId, timeOfDay, ... |
| `apps/cli/src/cli/human/script-show.ts` | shown, value, argument, Declared, scriptShowView, ... |
| `apps/cli/src/cli/human/source-authoring.ts` | folder, plan, source, finding, renderSourceRegistrationPlan, ... |
| `apps/cli/src/cli/human/status.ts` | scopeText, declaringNothing, row, address, code, ... |
| `apps/cli/src/cli/human/style.ts` | withReferences, absolutePath, ReferenceAddress, Style, path, ... |
| `apps/cli/src/cli/human/sync.ts` | plan, lead, style, units, deliverySections, ... |
| `apps/cli/src/cli/human/text.ts` | startLine, FlowOptions, current, line, widestPath, ... |
| `apps/cli/src/cli/human/types-view.ts` | writes, applied, payloads, plan, envelope, ... |
| `apps/cli/src/cli/human/upgrade.ts` | renderUpgradeGuide, envelope, guide, style |
| `apps/cli/src/cli/human/version.ts` | report, envelope, style, renderVersion |
| `apps/cli/src/cli/human/view.test.ts` | about, Diagnostic, details |
| `apps/cli/src/cli/human/view.ts` | needAttention, style, envelope, linkAddressText, keys, ... |
| `apps/cli/src/domain/docs/docs-schema.ts` | DocsLinkOutcome |
| `apps/cli/src/domain/identity/ordering.test.ts` | result, paths, values, message, values |
| `apps/cli/src/domain/imports/import-schema.ts` | ImportState |
| `apps/cli/src/domain/links/pending-removal-schema.ts` | PendingRemoval |
| `apps/cli/src/domain/reconciliation/dropped-intent-schema.ts` | DroppedDocsAttachment |
| `apps/cli/src/domain/reconciliation/reconciliation-schema.ts` | ReconciliationUnitPlan, ReconciliationDirectoryAlias |
| `apps/cli/src/domain/reconciliation/removal-schema.ts` | RemovalActionOutcome |
| `apps/cli/src/domain/sources/catalog-report.test.ts` | kindFact, resource |
| `apps/cli/src/domain/sources/catalog-report.ts` | issueConcerns, CatalogResource, CatalogReport, options, unhealthySourceIssue, ... |
| `apps/cli/src/domain/status/status-schema.ts` | StatusNamespace, StatusPayloadDestination |
| `apps/cli/src/features/docs/docs-links.ts` | action, docsChangeOutcome, failure |
| `apps/cli/src/features/doctor/doctor-observations.test.ts` | message, resourceIssue, code, sourcePath |
| `apps/cli/src/features/reconciliation/agent.ts` | adapters, decodeAdapterInput |
| `apps/cli/src/features/reconciliation/reconciliation.ts` | KindPlan |
| `apps/cli/src/features/refresh/project-refresh-schema.ts` | ProjectRefreshProject, ProjectRefreshChange |
| `apps/cli/src/features/status/status-causes.test.ts` | issues, withProfile, incomplete |
| `apps/cli/test/execution-cli.system.test.ts` | Fixture |
| `apps/cli/test/machine-init.host.test.ts` | planOf, envelope |
| `apps/website/components/llms-txt.ts` | entry, line |

## Entry Points

- `apps/cli/src/cli/human/run-reader.ts::readerSearchView`
- `apps/cli/src/cli/human/run-history.ts::historyShowView`
- `apps/cli/src/cli/human/help.ts::onSome@120`
- `apps/cli/src/cli/human/plan.ts::onSome@427`
- `apps/cli/src/cli/human/init.ts::renderInit`

## Connected Communities

- **src/figures +40 dirs** (128 cross-edges)
- **features/imports +43 dirs** (55 cross-edges)
- **cli/src · commandLine** (26 cross-edges)
- **features/imports +15 dirs** (15 cross-edges)
- **features/imports +19 dirs** (15 cross-edges)
- **src/figures +18 dirs** (9 cross-edges)
- **domain/bundles +14 dirs** (8 cross-edges)
- **cli/src · argvLine** (6 cross-edges)
- **reader/src +15 dirs** (6 cross-edges)
- **cli/src · join** (4 cross-edges)
- **evals/src +10 dirs** (4 cross-edges)
- **cli/test +16 dirs** (4 cross-edges)
- **reader/src +18 dirs** (4 cross-edges)
- **features/imports +8 dirs** (4 cross-edges)
- **cli/test +12 dirs** (4 cross-edges)
- **cli/human · intoHint** (3 cross-edges)
- **cli · makeStyle** (3 cross-edges)
- **cli/human · ignoreLines** (3 cross-edges)
- **cli/human · period** (3 cross-edges)
- **. +4 dirs** (3 cross-edges)
- **cli/human · envelopeOf** (2 cross-edges)
- **cli · stepKey** (2 cross-edges)
- **cli/human · formatBytes** (2 cross-edges)
- **cli/test +23 dirs** (2 cross-edges)
- **cli/human · removalRows** (2 cross-edges)
- **features/reconciliation +28 dirs** (2 cross-edges)
- **reader/src +5 dirs · from** (2 cross-edges)
- **scripts +10 dirs** (1 cross-edges)
- **cli/human +2 dirs · match** (1 cross-edges)
- **cli/src · fittingBody** (1 cross-edges)
- **cli/src · docsSyncPart** (1 cross-edges)
- **src/cli · invocation** (1 cross-edges)
- **cli · renderHuman** (1 cross-edges)
- **. +2 dirs · keyWithin** (1 cross-edges)
- **cli/human +4 dirs** (1 cross-edges)
- **cli/human +2 dirs · projectMonogram** (1 cross-edges)
- **cli/src · referenceFor** (1 cross-edges)
- **cli/human · foreignText** (1 cross-edges)
- **cli/human · runOutcomeBeforeHistory** (1 cross-edges)
- **features/imports +2 dirs · compareFolderToRecord** (1 cross-edges)
- **. +6 dirs · record** (1 cross-edges)
- **cli/src · payloadDestination** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-136")
explore(operation:"context", task:"understand cli/human +17 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"apps/cli/src/cli/human/run-reader.ts::readerSearchView"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
