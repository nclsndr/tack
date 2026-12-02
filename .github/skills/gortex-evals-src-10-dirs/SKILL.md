---
name: gortex-evals-src-10-dirs
description: "Work in the evals/src +10 dirs area — 514 symbols across 32 files (82% cohesion)"
---

# evals/src +10 dirs

514 symbols | 32 files | 82% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/human/import-views.ts`
- `apps/cli/src/cli/human/view.ts`
- `apps/cli/src/features/removal/removal-apply.ts`
- `apps/cli/src/features/sources/source.ts`
- `apps/cli/src/release.system.test.ts`
- `evals/src/bridge.ts`
- `evals/src/campaign-file.ts`
- `evals/src/campaign.test.ts`
- `evals/src/campaign.ts`
- `evals/src/command-evidence.ts`
- `evals/src/contract.ts`
- `evals/src/docker-backend.test.ts`
- `evals/src/docker-backend.ts`
- `evals/src/drivers.ts`
- `evals/src/main.test.ts`
- `evals/src/main.ts`
- `evals/src/plan.test-support.ts`
- `evals/src/plan.test.ts`
- `evals/src/plan.ts`
- `evals/src/process.ts`
- `evals/src/report.test.ts`
- `evals/src/report.ts`
- `evals/src/store.ts`
- `evals/tasks/example/report-version.test.ts`
- `packages/core/test/capability-copies.test.ts`
- `packages/core/test/outcome-schema.test.ts`
- `packages/core/test/script.test.ts`
- `packages/reader/src/figures/issues.ts`
- `packages/reader/src/navigation.ts`
- `scripts/init-ai-skills.ts`
- `scripts/reset-ai-skills.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | log, isArray, toFixed, splice, isFinite, ... |
| `apps/cli/src/cli/human/import-views.ts` | bytes, sizeText |
| `apps/cli/src/cli/human/view.ts` | value, stringsOf |
| `apps/cli/src/features/removal/removal-apply.ts` | prepare, state |
| `apps/cli/src/features/sources/source.ts` | value, declaredCount |
| `apps/cli/src/release.system.test.ts` | normalizedText, parsedValue, record, value, parsed, ... |
| `evals/src/bridge.ts` | busy, bytes, denials, status, server, ... |
| `evals/src/campaign-file.ts` | input, folder, rest, location, path, ... |
| `evals/src/campaign.test.ts` | context, backend.launch, cancellingTask.prepare, fixedFixture, log |
| `evals/src/campaign.ts` | suite, trial, results, error, proven, ... |
| `evals/src/command-evidence.ts` | executions, input, commandEvidence, value |
| `evals/src/contract.ts` | TaskFamily, Grade, PreparedTask, TrialLimits, TaskSuite, ... |
| `evals/src/docker-backend.test.ts` | launchOnce, trialFor, driver, launched, change, ... |
| `evals/src/docker-backend.ts` | folders, result, messages, result, request, ... |
| `evals/src/drivers.ts` | driver, AgentDriver, raw, CodexSandboxMode, normalize, ... |
| `evals/src/main.test.ts` | extra, trials, planToken, plan, filters, ... |
| `evals/src/main.ts` | trialTask, world, loadSuite, money, command, ... |
| `evals/src/plan.test-support.ts` | change, plannedTrialFixture |
| `evals/src/plan.test.ts` | pick, filters |
| `evals/src/plan.ts` | value, value, suite, value, SkillFile, ... |
| `evals/src/process.ts` | driver, world, image, successful, options, ... |
| `evals/src/report.test.ts` | metadata, costUsd, execution |
| `evals/src/report.ts` | launched, cell, renderReport, reported, results, ... |
| `evals/src/store.ts` | target, error, directory, readCampaign, directory, ... |
| `evals/tasks/example/report-version.test.ts` | seen, exitCode, fakeContext, context, stdout |
| `packages/core/test/capability-copies.test.ts` | definition.run |
| `packages/core/test/outcome-schema.test.ts` | script.run |
| `packages/core/test/script.test.ts` | script.run, script.run, script.run |
| `packages/reader/src/figures/issues.ts` | value, isRecord |
| `packages/reader/src/navigation.ts` | Item, name, byRecency, label |
| `scripts/init-ai-skills.ts` | Skill, initAiSkills, updated, skillNameSet, pruned, ... |
| `scripts/reset-ai-skills.ts` | removedFromTarget, removed, targetDir, main |

## Connected Communities

- **src/figures +40 dirs** (54 cross-edges)
- **reader/src +15 dirs** (21 cross-edges)
- **features/imports +43 dirs** (18 cross-edges)
- **cli/test +23 dirs** (16 cross-edges)
- **src/figures +18 dirs** (11 cross-edges)
- **cli/test +16 dirs** (10 cross-edges)
- **features/imports +19 dirs** (9 cross-edges)
- **reader/src +6 dirs** (6 cross-edges)
- **features/reconciliation +28 dirs** (5 cross-edges)
- **scripts +10 dirs** (4 cross-edges)
- **features/imports +15 dirs** (3 cross-edges)
- **cli/test +10 dirs** (3 cross-edges)
- **reader/src +5 dirs · ReaderLayout** (2 cross-edges)
- **features/profiles +7 dirs** (2 cross-edges)
- **scripts · linkSkill** (2 cross-edges)
- **reader/src +18 dirs** (2 cross-edges)
- **features/imports +8 dirs** (1 cross-edges)
- **reader/src +5 dirs · from** (1 cross-edges)
- **scripts · resetAiSkills** (1 cross-edges)
- **scripts · pruneStaleLinks** (1 cross-edges)
- **evals/src · runProcess** (1 cross-edges)
- **cli · State** (1 cross-edges)
- **domain/bundles +14 dirs** (1 cross-edges)
- **cli/test +12 dirs** (1 cross-edges)
- **core/src +3 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-813")
explore(operation:"context", task:"understand evals/src +10 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
