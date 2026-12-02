---
name: gortex-reader-src-18-dirs
description: "Work in the reader/src +18 dirs area — 162 symbols across 24 files (58% cohesion)"
---

# reader/src +18 dirs

162 symbols | 24 files | 58% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/bootstrap/core.ts`
- `apps/cli/src/cli/commands/index.ts`
- `apps/cli/src/cli/host/run.test.ts`
- `apps/cli/src/cli/human/status.ts`
- `apps/cli/src/cli/routes/script.test.ts`
- `apps/cli/src/domain/choices/dependency-resolution.ts`
- `apps/cli/src/domain/profiles/inventory-collisions.ts`
- `apps/cli/src/domain/runtime-neutral.ts`
- `apps/cli/src/features/execution/execution.test.ts`
- `apps/cli/src/features/links/link-engine.ts`
- `apps/cli/src/features/profiles/bundle-files.ts`
- `apps/cli/src/features/sources/docs-discovery.test.ts`
- `apps/cli/src/services/execution-platform.ts`
- `apps/cli/test/support/setup/build-cli.ts`
- `apps/cli/test/support/setup/git-isolation.ts`
- `apps/website/demo/machine/memory-file-system.ts`
- `packages/reader/src/figures/engine-layout.ts`
- `packages/reader/src/figures/static-props.ts`
- `packages/reader/src/figures/system.tsx`
- `packages/reader/src/parsed-source.ts`
- `packages/reader/src/resource-config.test.ts`
- `packages/reader/src/source.ts`
- `scripts/init-ai-skills.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | set, forEach |
| `apps/cli/src/bootstrap/core.ts` | transcript |
| `apps/cli/src/cli/commands/index.ts` | runParser.receive, received |
| `apps/cli/src/cli/host/run.test.ts` | chunk, text, stdout |
| `apps/cli/src/cli/human/status.ts` | style, sharing, physical, aliasLines, report, ... |
| `apps/cli/src/cli/routes/script.test.ts` | scene, answer |
| `apps/cli/src/domain/choices/dependency-resolution.ts` | nodeIndex, indexes, blockersFor, targetKey, edges, ... |
| `apps/cli/src/domain/profiles/inventory-collisions.ts` | sources, name, address, profileDeliveryCollisions, names, ... |
| `apps/cli/src/domain/runtime-neutral.ts` | value, key, Map, first, lineOf, ... |
| `apps/cli/src/features/execution/execution.test.ts` | root, registerProject, options, names |
| `apps/cli/src/features/links/link-engine.ts` | intent, key, entries, previous, preparedBatchOf, ... |
| `apps/cli/src/features/profiles/bundle-files.ts` | cost, entry, add, previous, exhausted |
| `apps/cli/src/features/sources/docs-discovery.test.ts` | counting.readFileString, encoding, target |
| `apps/cli/src/services/execution-platform.ts` | WorkerRequest |
| `apps/cli/test/support/setup/build-cli.ts` | buildCli, result |
| `apps/cli/test/support/setup/git-isolation.ts` | dropInheritedGitVariables |
| `apps/website/demo/machine/memory-file-system.ts` | writeAll, buffer, write, chunk, onSome, ... |
| `packages/reader/src/figures/engine-layout.ts` | T, lay, pending, key, layOut, ... |
| `packages/reader/src/figures/static-props.ts` | source, isPattern, reexports, statement, source, ... |
| `packages/reader/src/figures/system.tsx` | link |
| `packages/reader/src/parsed-source.ts` | authoredTree, known, path, tree, text |
| `packages/reader/src/resource-config.test.ts` | declaration, docs |
| `packages/reader/src/source.ts` | routes, node, path, parsed, text, ... |
| `scripts/init-ai-skills.ts` | assertUniqueSkillNames, skill, skills, seen, existing |

## Connected Communities

- **features/imports +43 dirs** (11 cross-edges)
- **features/reconciliation +28 dirs** (9 cross-edges)
- **cli/human +17 dirs** (7 cross-edges)
- **src/figures +40 dirs** (7 cross-edges)
- **reader/src +6 dirs** (4 cross-edges)
- **domain/bundles +14 dirs** (3 cross-edges)
- **features/imports +19 dirs** (2 cross-edges)
- **platform/execution +6 dirs** (1 cross-edges)
- **src/figures +2 dirs** (1 cross-edges)
- **. +2 dirs · locate** (1 cross-edges)
- **cli/src · ownershipIssues** (1 cross-edges)
- **reader/src +1 dirs · route** (1 cross-edges)
- **demo/machine +8 dirs** (1 cross-edges)
- **cli/src · withSource** (1 cross-edges)
- **cli · initializeState** (1 cross-edges)
- **reader/src · scanImports** (1 cross-edges)
- **cli/test +2 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-790")
explore(operation:"context", task:"understand reader/src +18 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
