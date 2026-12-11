---
name: gortex-reader-src-5-dirs-readerlayout
description: "Work in the reader/src +5 dirs · ReaderLayout area — 219 symbols across 19 files (80% cohesion)"
---

# reader/src +5 dirs · ReaderLayout

219 symbols | 19 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/platform/execution/script-api-adapter.test.ts`
- `apps/cli/src/platform/execution/script-api-hooks.ts`
- `apps/website/components/landing/story.tsx`
- `evals/src/campaign.test.ts`
- `packages/reader/src/appearance.tsx`
- `packages/reader/src/authoring/components.tsx`
- `packages/reader/src/copy-control.tsx`
- `packages/reader/src/document-index.tsx`
- `packages/reader/src/editor.tsx`
- `packages/reader/src/glyph.tsx`
- `packages/reader/src/links.browser.test.ts`
- `packages/reader/src/menu.tsx`
- `packages/reader/src/runtime.browser.test.ts`
- `packages/reader/src/runtime.tsx`
- `packages/reader/src/sidebar.test.ts`
- `packages/reader/src/sidebar.ts`
- `packages/reader/src/state.ts`
- `packages/reader/src/tooltip.tsx`

## Key Files

| File | Symbols |
|------|---------|
| `` | removeEventListener, addEventListener |
| `apps/cli/src/platform/execution/script-api-adapter.test.ts` | pending.run, pending.run |
| `apps/cli/src/platform/execution/script-api-hooks.ts` | resolve, next, context, retry, error, ... |
| `apps/website/components/landing/story.tsx` | schedule, measure, box, travel, count, ... |
| `evals/src/campaign.test.ts` | _trial, _fixture, backend.launch, _prepared, signal, ... |
| `packages/reader/src/appearance.tsx` | sync, event, AppearanceControl, storedPreference, setPreference, ... |
| `packages/reader/src/authoring/components.tsx` | Term, container |
| `packages/reader/src/copy-control.tsx` | OptionText, id, CopyControl, isReady, implementationId, ... |
| `packages/reader/src/document-index.tsx` | href, document |
| `packages/reader/src/editor.tsx` | setEditor, storedEditor, stored, container, editor, ... |
| `packages/reader/src/glyph.tsx` | Glyph |
| `packages/reader/src/links.browser.test.ts` | useLocation, Content, MarkdownLinks, label, useNavigationType, ... |
| `packages/reader/src/menu.tsx` | ReaderPortalContainer |
| `packages/reader/src/runtime.browser.test.ts` | reader, name, input, handle, onClick, ... |
| `packages/reader/src/runtime.tsx` | event, state, width, navigation, setNavigationOpen, ... |
| `packages/reader/src/sidebar.test.ts` | name, item, getItem, setItem |
| `packages/reader/src/sidebar.ts` | parsed, width, layout, keyedSidebarWidth, width, ... |
| `packages/reader/src/state.ts` | callback, browserSearch, subscribe |
| `packages/reader/src/tooltip.tsx` | ReaderTooltip, container |

## Entry Points

- `packages/reader/src/runtime.tsx::ReaderLayout`

## Connected Communities

- **src/figures +40 dirs** (8 cross-edges)
- **features/imports +15 dirs** (4 cross-edges)
- **reader/src +5 dirs · from** (4 cross-edges)
- **cli/test +23 dirs** (4 cross-edges)
- **reader/src · DocumentIndex** (3 cross-edges)
- **reader/src +1 dirs · route** (3 cross-edges)
- **features/imports +43 dirs** (3 cross-edges)
- **src/figures +3 dirs · dispatchEvent** (3 cross-edges)
- **website/demo +2 dirs** (2 cross-edges)
- **reader/src +18 dirs** (2 cross-edges)
- **cli/test +16 dirs** (1 cross-edges)
- **. +2 dirs · locate** (1 cross-edges)
- **reader/src +1 dirs · ReaderDocument** (1 cross-edges)
- **cli/test +2 dirs** (1 cross-edges)
- **platform/execution · resolve** (1 cross-edges)
- **src/figures +3 dirs · querySelector** (1 cross-edges)
- **. +4 dirs** (1 cross-edges)
- **features/imports +19 dirs** (1 cross-edges)
- **reader/src · renderNodes** (1 cross-edges)
- **reader/src · contains** (1 cross-edges)
- **reader/src +15 dirs** (1 cross-edges)
- **evals/src +10 dirs** (1 cross-edges)
- **imports/providers +4 dirs** (1 cross-edges)
- **reader/src · counted** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-911")
explore(operation:"context", task:"understand reader/src +5 dirs · ReaderLayout", format:"gcx")
relations(operation:"usages", target:{symbol:"packages/reader/src/runtime.tsx::ReaderLayout"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
