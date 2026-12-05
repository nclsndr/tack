---
name: gortex-reader-src-5-dirs-from
description: "Work in the reader/src +5 dirs · from area — 138 symbols across 22 files (63% cohesion)"
---

# reader/src +5 dirs · from

138 symbols | 22 files | 63% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/features/choices/choice.ts`
- `apps/website/components/landing/landing.tsx`
- `packages/reader/src/appearance.browser.test.ts`
- `packages/reader/src/authoring/components.browser.test.ts`
- `packages/reader/src/browser.ts`
- `packages/reader/src/copy-control.browser.test.ts`
- `packages/reader/src/figures/architecture-map.browser.test.ts`
- `packages/reader/src/figures/figure.browser.test.ts`
- `packages/reader/src/figures/file-tree-layout.test.ts`
- `packages/reader/src/figures/file-tree.browser.test.ts`
- `packages/reader/src/figures/frame.browser.test.ts`
- `packages/reader/src/figures/schema-layout.test.ts`
- `packages/reader/src/figures/schema.browser.test.ts`
- `packages/reader/src/figures/system-layout.test.ts`
- `packages/reader/src/figures/system.browser.test.ts`
- `packages/reader/src/generated-corpus.test-support.ts`
- `packages/reader/src/project-header.browser.test.ts`
- `packages/reader/src/runtime.browser.test.ts`
- `packages/reader/src/runtime.tsx`
- `packages/reader/src/tooltip.browser.test.ts`
- `packages/reader/src/visuals.browser.test.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | getElementById, getAttribute, querySelectorAll, from, cloneNode |
| `apps/cli/src/features/choices/choice.ts` | right, left, current, rightIndex, leftIndex, ... |
| `apps/website/components/landing/landing.tsx` | setSelected, select, selected, count, index, ... |
| `packages/reader/src/appearance.browser.test.ts` | label, selected, button |
| `packages/reader/src/authoring/components.browser.test.ts` | name, tab |
| `packages/reader/src/browser.ts` | matches, interactionContext, range, root, selection, ... |
| `packages/reader/src/copy-control.browser.test.ts` | name, formats, labelled, element, item, ... |
| `packages/reader/src/figures/architecture-map.browser.test.ts` | element, text, button |
| `packages/reader/src/figures/figure.browser.test.ts` | button, element, links, text |
| `packages/reader/src/figures/file-tree-layout.test.ts` | words, count |
| `packages/reader/src/figures/file-tree.browser.test.ts` | element, text, button |
| `packages/reader/src/figures/frame.browser.test.ts` | name, button, found |
| `packages/reader/src/figures/schema-layout.test.ts` | synthetic, columns, groups, tables |
| `packages/reader/src/figures/schema.browser.test.ts` | chip, found, name |
| `packages/reader/src/figures/system-layout.test.ts` | layers, fan, label, grid, count, ... |
| `packages/reader/src/figures/system.browser.test.ts` | found, name, chip |
| `packages/reader/src/generated-corpus.test-support.ts` | name, offset, generatedCorpus, docs, notes, ... |
| `packages/reader/src/project-header.browser.test.ts` | selector, text |
| `packages/reader/src/runtime.browser.test.ts` | status, selector, previewed, titles, live |
| `packages/reader/src/runtime.tsx` | setNotice, section, copyBlock, doCopy, section, ... |
| `packages/reader/src/tooltip.browser.test.ts` | tip |
| `packages/reader/src/visuals.browser.test.ts` | button, element, label |

## Connected Communities

- **src/figures +40 dirs** (18 cross-edges)
- **cli/test +23 dirs** (13 cross-edges)
- **features/imports +19 dirs** (3 cross-edges)
- **reader/src +1 dirs · route** (2 cross-edges)
- **features/imports +43 dirs** (2 cross-edges)
- **reader/src +18 dirs** (2 cross-edges)
- **website/demo +2 dirs** (1 cross-edges)
- **cli/test +16 dirs** (1 cross-edges)
- **platform/execution +3 dirs · try** (1 cross-edges)
- **reader/src +1 dirs · render** (1 cross-edges)
- **scripts +10 dirs** (1 cross-edges)
- **features/imports +15 dirs** (1 cross-edges)
- **reader/src +6 dirs** (1 cross-edges)
- **cli/test +12 dirs** (1 cross-edges)
- **src/figures +3 dirs · querySelector** (1 cross-edges)
- **src/figures +18 dirs** (1 cross-edges)
- **. +6 dirs · record** (1 cross-edges)
- **reader/src +5 dirs · ReaderLayout** (1 cross-edges)
- **evals/src +10 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-844")
explore(operation:"context", task:"understand reader/src +5 dirs · from", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
