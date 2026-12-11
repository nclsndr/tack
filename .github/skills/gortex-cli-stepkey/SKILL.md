---
name: gortex-cli-stepkey
description: "Work in the cli · stepKey area — 139 symbols across 13 files (83% cohesion)"
---

# cli · stepKey

139 symbols | 13 files | 83% cohesion

## When to Use

Use this skill when working on files in:
- `apps/cli/src/cli/explorer/destination.ts`
- `apps/cli/src/cli/explorer/destinations.test.ts`
- `apps/cli/src/cli/explorer/edit.test.ts`
- `apps/cli/src/cli/explorer/edit.ts`
- `apps/cli/src/cli/explorer/model.test.ts`
- `apps/cli/src/cli/explorer/model.ts`
- `apps/cli/src/cli/explorer/profile-editor.ts`
- `apps/cli/src/cli/explorer/session.ts`
- `apps/cli/src/cli/human/view.ts`
- `apps/cli/test/cli-explorer-folders.unit.test.ts`
- `apps/cli/test/cli-explorer-frames.host.test.ts`
- `apps/cli/test/cli-explorer.host.test.ts`
- `apps/cli/test/support/explorer.ts`

## Key Files

| File | Symbols |
|------|---------|
| `apps/cli/src/cli/explorer/destination.ts` | key, options, closed, state, destination, ... |
| `apps/cli/src/cli/explorer/destinations.test.ts` | cwd, destinations |
| `apps/cli/src/cli/explorer/edit.test.ts` | copy, overrides, state, input |
| `apps/cli/src/cli/explorer/edit.ts` | destinationText, destination, ExplorerReview |
| `apps/cli/src/cli/explorer/model.test.ts` | input, keys, after, offset, entry, ... |
| `apps/cli/src/cli/explorer/model.ts` | entries, key, keys, state, state, ... |
| `apps/cli/src/cli/explorer/profile-editor.ts` | makeExplorerDestinations |
| `apps/cli/src/cli/explorer/session.ts` | input, loadPreview, characters, state, prompt.process, ... |
| `apps/cli/src/cli/human/view.ts` | namespaceText, namespace, form |
| `apps/cli/test/cli-explorer-folders.unit.test.ts` | label, initial |
| `apps/cli/test/cli-explorer-frames.host.test.ts` | staged, result, review, initial, step |
| `apps/cli/test/cli-explorer.host.test.ts` | latest, row, pressed, current, press, ... |
| `apps/cli/test/support/explorer.ts` | press, key, on, state, names, ... |

## Entry Points

- `apps/cli/src/cli/explorer/session.ts::prompt.process@114`
- `apps/cli/src/cli/explorer/model.ts::stepKey`

## Connected Communities

- **cli/explorer +1 dirs · folderSummary** (5 cross-edges)
- **cli/test +16 dirs** (4 cross-edges)
- **src/figures +40 dirs** (3 cross-edges)
- **features/imports +19 dirs** (2 cross-edges)
- **reader/src +5 dirs · findIndex** (2 cross-edges)
- **cli/test +23 dirs** (2 cross-edges)
- **features/imports +43 dirs** (2 cross-edges)
- **scripts +10 dirs** (2 cross-edges)
- **cli/explorer · sectionTree** (1 cross-edges)
- **reader/src +18 dirs** (1 cross-edges)
- **cli/explorer +1 dirs · walk** (1 cross-edges)
- **. +2 dirs · locate** (1 cross-edges)
- **cli · initialExplorerState** (1 cross-edges)
- **features/reconciliation +28 dirs** (1 cross-edges)
- **reader/src +5 dirs · from** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-68")
explore(operation:"context", task:"understand cli · stepKey", format:"gcx")
relations(operation:"usages", target:{symbol:"apps/cli/src/cli/explorer/session.ts::prompt.process@114"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
