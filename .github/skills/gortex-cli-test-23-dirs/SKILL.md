---
name: gortex-cli-test-23-dirs
description: "Work in the cli/test +23 dirs area — 144 symbols across 42 files (50% cohesion)"
---

# cli/test +23 dirs

144 symbols | 42 files | 50% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/explorer/destinations.test.ts`
- `apps/cli/src/cli/explorer/editor.test.ts`
- `apps/cli/src/cli/explorer/entries.test.ts`
- `apps/cli/src/cli/human/mutation-views.test.ts`
- `apps/cli/src/cli/human/mutation-views.ts`
- `apps/cli/src/domain/docs/docs-schema.ts`
- `apps/cli/src/domain/links/link-record-schema.test.ts`
- `apps/cli/src/domain/profiles/profile-schema.ts`
- `apps/cli/src/domain/profiles/publication-text.ts`
- `apps/cli/src/domain/sources/declaration-text.ts`
- `apps/cli/src/domain/state/state-intent.ts`
- `apps/cli/src/features/check/check-paths.ts`
- `apps/cli/src/features/choices/choice.ts`
- `apps/cli/src/features/docs/docs-selection.ts`
- `apps/cli/src/features/docs/docs.ts`
- `apps/cli/src/features/doctor/doctor.test.ts`
- `apps/cli/src/features/execution/execution.test.ts`
- `apps/cli/src/features/imports/import-reach.test.ts`
- `apps/cli/src/features/profiles/bundle-snapshot.ts`
- `apps/cli/src/features/reconciliation/reconciliation.test.ts`
- `apps/cli/src/features/reconciliation/reconciliation.ts`
- `apps/cli/src/features/sources/source.test.ts`
- `apps/cli/src/features/sources/source.ts`
- `apps/cli/src/platform/git/worktree-list.ts`
- `apps/cli/test/cli-discovery.unit.test.ts`
- `apps/cli/test/cli-explorer-pty.system.test.ts`
- `apps/cli/test/doctor-cli.host.test.ts`
- `apps/cli/test/doctor.host.test.ts`
- `apps/cli/test/doctor.system.test.ts`
- `apps/cli/test/guidance-commands.repo.test.ts`
- `apps/cli/test/import-display.host.test.ts`
- `apps/cli/test/import-sync.host.test.ts`
- `apps/cli/test/setup-hints.host.test.ts`
- `apps/website/components/llms-txt.ts`
- `apps/website/docs-pages.test.ts`
- `evals/src/docker-backend.test.ts`
- `packages/reader/src/document-route.ts`
- `packages/reader/src/engine.ts`
- `packages/reader/src/figures/architecture-map-model.ts`
- `packages/reader/src/figures/schema-model.test.ts`
- `packages/reader/src/runtime.browser.test.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | find |
| `apps/cli/src/cli/explorer/destinations.test.ts` | title, byTitle |
| `apps/cli/src/cli/explorer/editor.test.ts` | editorFor, namespace |
| `apps/cli/src/cli/explorer/entries.test.ts` | title, byTitle |
| `apps/cli/src/cli/human/mutation-views.test.ts` | docsSettings, settings |
| `apps/cli/src/cli/human/mutation-views.ts` | warnedCandidates, envelope |
| `apps/cli/src/domain/docs/docs-schema.ts` | DocsProject |
| `apps/cli/src/domain/links/link-record-schema.test.ts` | item, records, recordOf |
| `apps/cli/src/domain/profiles/profile-schema.ts` | ProfilePublication |
| `apps/cli/src/domain/profiles/publication-text.ts` | section, publications, profilesEdit, after, publishProfileText, ... |
| `apps/cli/src/domain/sources/declaration-text.ts` | applyDeclarationTextEdit, DeclarationTextEdit, text, edit |
| `apps/cli/src/domain/state/state-intent.ts` | project, docsSettingsFor, fixed, allDocsSettings, writing, ... |
| `apps/cli/src/features/check/check-paths.ts` | addressLine, address |
| `apps/cli/src/features/choices/choice.ts` | namespace, state, requireChoiceNamespace |
| `apps/cli/src/features/docs/docs-selection.ts` | projectName, resources, settings, source, state, ... |
| `apps/cli/src/features/docs/docs.ts` | settingsFor, projectName, state |
| `apps/cli/src/features/doctor/doctor.test.ts` | checkOf, report, id |
| `apps/cli/src/features/execution/execution.test.ts` | startedAt, runId |
| `apps/cli/src/features/imports/import-reach.test.ts` | path, id |
| `apps/cli/src/features/profiles/bundle-snapshot.ts` | value, destination, moved, temporarySource |
| `apps/cli/src/features/reconciliation/reconciliation.test.ts` | directory, name |
| `apps/cli/src/features/reconciliation/reconciliation.ts` | name, holder, writerFor, canonical |
| `apps/cli/src/features/sources/source.test.ts` | name, byPath |
| `apps/cli/src/features/sources/source.ts` | registrations, canonicalPath, registrationAt, sourceService |
| `apps/cli/src/platform/git/worktree-list.ts` | label, valueAttribute |
| `apps/cli/test/cli-discovery.unit.test.ts` | command, contractOf, command, slotsOf |
| `apps/cli/test/cli-explorer-pty.system.test.ts` | command, args, ran |
| `apps/cli/test/doctor-cli.host.test.ts` | outcomeOf, id, report |
| `apps/cli/test/doctor.host.test.ts` | outcomeOf, report, id |
| `apps/cli/test/doctor.system.test.ts` | outcomeOf, id, report |
| `apps/cli/test/guidance-commands.repo.test.ts` | prefix, commands, segments |
| `apps/cli/test/import-display.host.test.ts` | name, named, list |
| `apps/cli/test/import-sync.host.test.ts` | unit, received, target, project |
| `apps/cli/test/setup-hints.host.test.ts` | projectsCheckOf, envelope |
| `apps/website/components/llms-txt.ts` | entry, sectionOf |
| `apps/website/docs-pages.test.ts` | page, route, pageText |
| `evals/src/docker-backend.test.ts` | setting, key, setting, key |
| `packages/reader/src/document-route.ts` | documents, Document, documentAt, pathname |
| `packages/reader/src/engine.ts` | remarkPlugins.worktree, path |
| `packages/reader/src/figures/architecture-map-model.ts` | MapBarrier, b, barrierBetween, a |
| `packages/reader/src/figures/schema-model.test.ts` | model, lens, label, found |
| `packages/reader/src/runtime.browser.test.ts` | pathname, pathnameToRouteService |

## Connected Communities

- **features/imports +43 dirs** (5 cross-edges)
- **features/imports +19 dirs** (4 cross-edges)
- **src/figures +40 dirs** (3 cross-edges)
- **features/imports +2 dirs · compareFolderToRecord** (1 cross-edges)
- **cli/test +12 dirs** (1 cross-edges)
- **cli/src · stagedState** (1 cross-edges)
- **cli/src · managedLinkTargetIdentity** (1 cross-edges)
- **cli/test +16 dirs** (1 cross-edges)
- **cli/test +7 dirs** (1 cross-edges)
- **cli/test +10 dirs** (1 cross-edges)
- **src/figures +18 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-778")
explore(operation:"context", task:"understand cli/test +23 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
