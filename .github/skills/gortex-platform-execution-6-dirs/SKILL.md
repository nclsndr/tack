---
name: gortex-platform-execution-6-dirs
description: "Work in the platform/execution +6 dirs area — 133 symbols across 18 files (83% cohesion)"
---

# platform/execution +6 dirs

133 symbols | 18 files | 83% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/routes/script.test.ts`
- `apps/cli/src/domain/execution/execution-schema.test.ts`
- `apps/cli/src/domain/execution/execution-schema.ts`
- `apps/cli/src/features/execution/execution.ts`
- `apps/cli/src/platform/execution/execution-platform.ts`
- `apps/cli/src/platform/execution/execution.test.ts`
- `apps/cli/src/platform/execution/logs.ts`
- `apps/cli/src/platform/execution/protocol.ts`
- `apps/cli/src/platform/execution/run-outcome.test.ts`
- `apps/cli/src/platform/execution/run-outcome.ts`
- `apps/cli/src/platform/execution/secrets.ts`
- `apps/cli/src/platform/execution/shell.ts`
- `apps/cli/src/platform/execution/supervisor.test.ts`
- `apps/cli/src/platform/execution/supervisor.ts`
- `apps/cli/src/platform/execution/worker-invocation.ts`
- `apps/cli/src/release.ts`
- `apps/cli/src/services/execution-platform.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | finally |
| `apps/cli/src/cli/routes/script.test.ts` | succeeded, runId |
| `apps/cli/src/domain/execution/execution-schema.test.ts` | Pin |
| `apps/cli/src/domain/execution/execution-schema.ts` | stage, RunFailure, RunClassification, details, code, ... |
| `apps/cli/src/features/execution/execution.ts` | runId, emptyResult, outcome, error, tag, ... |
| `apps/cli/src/platform/execution/execution-platform.ts` | onRepeatSignal, now, listener |
| `apps/cli/src/platform/execution/execution.test.ts` | superviseUntilReadyThenExpire, pending, options, pending, readyPath, ... |
| `apps/cli/src/platform/execution/logs.ts` | logs, snapshot, observedEvents, now, reasons, ... |
| `apps/cli/src/platform/execution/protocol.ts` | FrameDecoder, end, buffered |
| `apps/cli/src/platform/execution/run-outcome.test.ts` | unexpectedExit, lastStage |
| `apps/cli/src/platform/execution/run-outcome.ts` | resolveRunOutcome, evidence, terminated, WorkerEvidence, reported, ... |
| `apps/cli/src/platform/execution/secrets.ts` | environment, environment, prepareSecretLookup, contents, error, ... |
| `apps/cli/src/platform/execution/shell.ts` | signalCommandTree, error, escalation, catch, closed, ... |
| `apps/cli/src/platform/execution/supervisor.test.ts` | killGroup, pid |
| `apps/cli/src/platform/execution/supervisor.ts` | message, interrupt, truncation, options, cleanupDiagnostics, ... |
| `apps/cli/src/platform/execution/worker-invocation.ts` | options, currentRuntime, WorkerRuntime, workerInvocation |
| `apps/cli/src/release.ts` | releaseSidecar, executablePath, resolveSidecar, moduleUrl, name, ... |
| `apps/cli/src/services/execution-platform.ts` | WorkerExecution, error, executionFailureOutcome |

## Connected Communities

- **platform/execution +3 dirs · try** (5 cross-edges)
- **features/imports +43 dirs** (4 cross-edges)
- **cli/src · push** (3 cross-edges)
- **features/imports +19 dirs** (2 cross-edges)
- **reader/src +5 dirs · ReaderLayout** (2 cross-edges)
- **. +2 dirs · locate** (2 cross-edges)
- **domain/bundles +14 dirs** (2 cross-edges)
- **src/figures +40 dirs** (2 cross-edges)
- **evals/src +10 dirs** (1 cross-edges)
- **platform/execution · admit** (1 cross-edges)
- **cli/test +16 dirs** (1 cross-edges)
- **platform/execution · execute** (1 cross-edges)
- **cli/test +2 dirs** (1 cross-edges)
- **cli/test +7 dirs** (1 cross-edges)
- **platform/execution · promise** (1 cross-edges)
- **reader/src +5 dirs · from** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-496")
explore(operation:"context", task:"understand platform/execution +6 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
