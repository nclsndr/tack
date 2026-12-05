---
name: gortex-core-src-3-dirs
description: "Work in the core/src +3 dirs area — 127 symbols across 9 files (87% cohesion)"
---

# core/src +3 dirs

127 symbols | 9 files | 87% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/platform/execution/script-api-adapter.test.ts`
- `apps/cli/src/platform/execution/supervisor.test.ts`
- `apps/cli/test/discovery.system.test.ts`
- `apps/cli/test/version.system.test.ts`
- `packages/core/src/capabilities.ts`
- `packages/core/src/outcome-schema.ts`
- `packages/core/src/outcome.ts`
- `packages/core/src/run-script.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | getPrototypeOf, warn, debug, error |
| `apps/cli/src/platform/execution/script-api-adapter.test.ts` | run |
| `apps/cli/src/platform/execution/supervisor.test.ts` | recognized, coreOf, core, _logs, _truncation, ... |
| `apps/cli/test/discovery.system.test.ts` | args, run, run, result, fixture, ... |
| `apps/cli/test/version.system.test.ts` | fixture, root, run |
| `packages/core/src/capabilities.ts` | isCapabilityFailure, value |
| `packages/core/src/outcome-schema.ts` | value, byteLength, EncodedRunOutcome |
| `packages/core/src/outcome.ts` | LogTruncation, encodeRunOutcome, RunOutcome, key, result, ... |
| `packages/core/src/run-script.ts` | cause, inspected, truncate, value, encodedInput, ... |

## Connected Communities

- **features/imports +19 dirs** (4 cross-edges)
- **reader/src +15 dirs** (3 cross-edges)
- **src/figures +18 dirs** (3 cross-edges)
- **evals/src +10 dirs** (3 cross-edges)
- **src/figures +40 dirs** (2 cross-edges)
- **features/profiles +7 dirs** (1 cross-edges)
- **features/imports +43 dirs** (1 cross-edges)
- **cli/test +16 dirs** (1 cross-edges)
- **core/test +2 dirs** (1 cross-edges)
- **domain/bundles +14 dirs** (1 cross-edges)
- **reader/src +5 dirs · findIndex** (1 cross-edges)
- **cli/test +23 dirs** (1 cross-edges)
- **cli/test +12 dirs** (1 cross-edges)
- **core · Secret** (1 cross-edges)
- **. +2 dirs · locate** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-822")
explore(operation:"context", task:"understand core/src +3 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
