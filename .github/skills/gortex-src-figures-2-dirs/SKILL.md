---
name: gortex-src-figures-2-dirs
description: "Work in the src/figures +2 dirs area — 342 symbols across 24 files (82% cohesion)"
---

# src/figures +2 dirs

342 symbols | 24 files | 82% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/website/components/features-page/content.ts`
- `packages/reader/src/figures/architecture-map-layout.ts`
- `packages/reader/src/figures/architecture-map-model.test.ts`
- `packages/reader/src/figures/architecture-map-model.ts`
- `packages/reader/src/figures/authored-model.test.ts`
- `packages/reader/src/figures/authored-model.ts`
- `packages/reader/src/figures/cases.test.ts`
- `packages/reader/src/figures/cases.ts`
- `packages/reader/src/figures/catalog.ts`
- `packages/reader/src/figures/figure.tsx`
- `packages/reader/src/figures/file-tree-layout.test.ts`
- `packages/reader/src/figures/file-tree-layout.ts`
- `packages/reader/src/figures/file-tree-model.ts`
- `packages/reader/src/figures/issues.ts`
- `packages/reader/src/figures/layout-engine.ts`
- `packages/reader/src/figures/schema-layout.test.ts`
- `packages/reader/src/figures/schema-layout.ts`
- `packages/reader/src/figures/schema-model.test.ts`
- `packages/reader/src/figures/schema-model.ts`
- `packages/reader/src/figures/system-layout.test.ts`
- `packages/reader/src/figures/system-layout.ts`
- `packages/reader/src/figures/system-model.test.ts`
- `packages/reader/src/figures/system-model.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | lastIndexOf |
| `apps/website/components/features-page/content.ts` | Lens |
| `packages/reader/src/figures/architecture-map-layout.ts` | architectureLayoutIssues, layout |
| `packages/reader/src/figures/architecture-map-model.test.ts` | small, overrides |
| `packages/reader/src/figures/architecture-map-model.ts` | seenTiers, cases, known, state, lens, ... |
| `packages/reader/src/figures/authored-model.test.ts` | input, issuesOf |
| `packages/reader/src/figures/authored-model.ts` | seen, inputs, badges, spreads, options, ... |
| `packages/reader/src/figures/cases.test.ts` | fields, lens, where, at, cases.lens, ... |
| `packages/reader/src/figures/cases.ts` | replays, raw, LensFields, value, caseId, ... |
| `packages/reader/src/figures/catalog.ts` | authoredFigureIssues, model, model, issues, props, ... |
| `packages/reader/src/figures/figure.tsx` | width, start, BoxProps, note, leader, ... |
| `packages/reader/src/figures/file-tree-layout.test.ts` | source, tree |
| `packages/reader/src/figures/file-tree-layout.ts` | hasNotes, layout, room, fileTreeLayoutIssues |
| `packages/reader/src/figures/file-tree-model.ts` | value, grammar, parsed, source, lines, ... |
| `packages/reader/src/figures/issues.ts` | idIssues, text, value, message, value, ... |
| `packages/reader/src/figures/layout-engine.ts` | loadLayoutEngine |
| `packages/reader/src/figures/schema-layout.test.ts` | props, laid, model, room |
| `packages/reader/src/figures/schema-layout.ts` | layout, schemaLayoutIssues |
| `packages/reader/src/figures/schema-model.test.ts` | props, lines |
| `packages/reader/src/figures/schema-model.ts` | at, tables, authoredGroups, where, typed, ... |
| `packages/reader/src/figures/system-layout.test.ts` | width, laid, model, layout, props |
| `packages/reader/src/figures/system-layout.ts` | fitting, tried, layoutSystem, SystemRegion, model, ... |
| `packages/reader/src/figures/system-model.test.ts` | lines, props |
| `packages/reader/src/figures/system-model.ts` | issues, readLinks, seen, ruleText, props, ... |

## Entry Points

- `packages/reader/src/figures/schema-model.ts::cases.lens@386`
- `packages/reader/src/figures/schema-model.ts::readTables`

## Connected Communities

- **features/imports +43 dirs** (49 cross-edges)
- **src/figures +40 dirs** (38 cross-edges)
- **domain/bundles +14 dirs** (29 cross-edges)
- **features/imports +19 dirs** (13 cross-edges)
- **cli/test +23 dirs** (12 cross-edges)
- **reader/src +18 dirs** (11 cross-edges)
- **src/figures +18 dirs** (6 cross-edges)
- **evals/src +10 dirs** (5 cross-edges)
- **cli/test +7 dirs** (5 cross-edges)
- **cli/test +16 dirs** (4 cross-edges)
- **src/figures · route** (3 cross-edges)
- **src/figures · boxNeeds** (2 cross-edges)
- **features/imports +15 dirs** (2 cross-edges)
- **scripts +10 dirs** (2 cross-edges)
- **reader/src +5 dirs · from** (1 cross-edges)
- **cli/routes +7 dirs** (1 cross-edges)
- **cli/test +10 dirs** (1 cross-edges)
- **reader/src +15 dirs** (1 cross-edges)
- **cli/test +2 dirs** (1 cross-edges)
- **cli/test +12 dirs** (1 cross-edges)
- **imports/providers +4 dirs** (1 cross-edges)
- **src/figures · layoutFileTree** (1 cross-edges)
- **src/figures · resolveLinks** (1 cross-edges)
- **features/profiles +7 dirs** (1 cross-edges)
- **reader/src +5 dirs · findIndex** (1 cross-edges)
- **src/figures · labelSpot** (1 cross-edges)
- **features/reconciliation +28 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-864")
explore(operation:"context", task:"understand src/figures +2 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"packages/reader/src/figures/schema-model.ts::cases.lens@386"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
