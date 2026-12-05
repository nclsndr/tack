---
name: gortex-imports-providers-4-dirs
description: "Work in the imports/providers +4 dirs area — 170 symbols across 9 files (78% cohesion)"
---

# imports/providers +4 dirs

170 symbols | 9 files | 78% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/domain/hints/next-commands.ts`
- `apps/cli/src/domain/imports/providers/github.ts`
- `apps/cli/src/domain/imports/providers/provider.ts`
- `apps/cli/src/domain/imports/providers/registry.ts`
- `apps/cli/src/features/imports/import-location.ts`
- `apps/cli/src/features/imports/import-verdict.ts`
- `apps/cli/src/features/imports/import.ts`
- `packages/reader/src/search.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | toLowerCase |
| `apps/cli/src/domain/hints/next-commands.ts` | NextCommands |
| `apps/cli/src/domain/imports/providers/github.ts` | parseSshPath, parts, repoText, parseUrl, checkRepository, ... |
| `apps/cli/src/domain/imports/providers/provider.ts` | ProviderUrl, ImportProvider, next, message, ImportLocationRefusal, ... |
| `apps/cli/src/domain/imports/providers/registry.ts` | locationHelpText, providerNamesText, providers, providers, providers, ... |
| `apps/cli/src/features/imports/import-location.ts` | urlExamples, ref, provider, providers, providers, ... |
| `apps/cli/src/features/imports/import-verdict.ts` | DestinationVerdict, ImportOrigin |
| `apps/cli/src/features/imports/import.ts` | matchSkill, Judged, wanted, candidates, exact |
| `packages/reader/src/search.ts` | documentScore, block, blockScore, text, document, ... |

## Connected Communities

- **cli/test +16 dirs** (17 cross-edges)
- **src/figures +40 dirs** (16 cross-edges)
- **features/imports +19 dirs** (15 cross-edges)
- **features/imports +43 dirs** (9 cross-edges)
- **features/imports +15 dirs** (5 cross-edges)
- **cli/src · join** (3 cross-edges)
- **cli/test +12 dirs** (2 cross-edges)
- **src/figures +18 dirs** (2 cross-edges)
- **cli/test +7 dirs** (2 cross-edges)
- **cli/test +23 dirs** (2 cross-edges)
- **reader/src +5 dirs · findIndex** (1 cross-edges)
- **features/reconciliation +28 dirs** (1 cross-edges)
- **scripts +10 dirs** (1 cross-edges)
- **cli/src · canonicalLocation** (1 cross-edges)
- **reader/src +15 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-174")
explore(operation:"context", task:"understand imports/providers +4 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
