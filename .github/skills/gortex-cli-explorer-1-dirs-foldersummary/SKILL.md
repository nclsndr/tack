---
name: gortex-cli-explorer-1-dirs-foldersummary
description: "Work in the cli/explorer +1 dirs · folderSummary area — 143 symbols across 8 files (79% cohesion)"
---

# cli/explorer +1 dirs · folderSummary

143 symbols | 8 files | 79% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/explorer/edit.ts`
- `apps/cli/src/cli/explorer/editor.ts`
- `apps/cli/src/cli/explorer/entries.ts`
- `apps/cli/src/cli/explorer/folder.ts`
- `apps/cli/src/cli/explorer/hints.ts`
- `apps/cli/src/cli/explorer/model.ts`
- `apps/cli/src/cli/explorer/session.test.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | filter |
| `apps/cli/src/cli/explorer/edit.ts` | editableValue, stageRefusal, editable, EditState, resetRefusal, ... |
| `apps/cli/src/cli/explorer/editor.ts` | count, tag |
| `apps/cli/src/cli/explorer/entries.ts` | segments, relative, foldersUnder, resource |
| `apps/cli/src/cli/explorer/folder.ts` | request, next, wanted, targets, eligible, ... |
| `apps/cli/src/cli/explorer/hints.ts` | entryHints, staged, edit, folderHints, footerKeys, ... |
| `apps/cli/src/cli/explorer/model.ts` | state, visibleEntries, ExplorerEntry, words |
| `apps/cli/src/cli/explorer/session.test.ts` | skill, name |

## Connected Communities

- **src/figures +40 dirs** (6 cross-edges)
- **domain/bundles +14 dirs** (4 cross-edges)
- **features/imports +43 dirs** (4 cross-edges)
- **features/profiles +7 dirs** (2 cross-edges)
- **. +2 dirs · locate** (2 cross-edges)
- **cli/test +16 dirs** (2 cross-edges)
- **features/imports +15 dirs** (2 cross-edges)
- **cli · PendingChange** (1 cross-edges)
- **features/imports +19 dirs** (1 cross-edges)
- **cli/test +23 dirs** (1 cross-edges)
- **reader/src +18 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-782")
explore(operation:"context", task:"understand cli/explorer +1 dirs · folderSummary", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
