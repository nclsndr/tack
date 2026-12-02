---
name: gortex-demo-machine-8-dirs
description: "Work in the demo/machine +8 dirs area — 231 symbols across 20 files (78% cohesion)"
---

# demo/machine +8 dirs

231 symbols | 20 files | 78% cohesion

## When to Use

Use this skill when working on files in:
- `apps/cli/src/platform/execution/supervisor.test.ts`
- `apps/cli/test/execution-cli.system.test.ts`
- `apps/cli/test/support/git-shim.ts`
- `apps/cli/test/support/import-world.ts`
- `apps/website/demo/browser-tack.ts`
- `apps/website/demo/demo-shell.ts`
- `apps/website/demo/demo-world.ts`
- `apps/website/demo/machine-view.ts`
- `apps/website/demo/machine/memory-file-system.test.ts`
- `apps/website/demo/machine/memory-file-system.ts`
- `apps/website/demo/machine/memory-git.test.ts`
- `apps/website/demo/machine/memory-git.ts`
- `apps/website/demo/machine/memory-volume.ts`
- `evals/src/campaign-file.test.ts`
- `evals/src/docker-backend.test.ts`
- `packages/reader/src/figures/static-props.ts`
- `packages/reader/src/figures/tokens.test.ts`
- `packages/reader/src/server-boundary.test.ts`
- `packages/reader/src/server.test.ts`
- `scripts/build-release.ts`

## Key Files

| File | Symbols |
|------|---------|
| `apps/cli/src/platform/execution/supervisor.test.ts` | waitForFile, settled, path |
| `apps/cli/test/execution-cli.system.test.ts` | readDisk |
| `apps/cli/test/support/git-shim.ts` | log, shimCalls |
| `apps/cli/test/support/import-world.ts` | walk, snapshotTree, directory, child, relative, ... |
| `apps/website/demo/browser-tack.ts` | output, runBrowserTack, machine, options, exitCode, ... |
| `apps/website/demo/demo-shell.ts` | makeDemoSession, tree, help, machine, absolute, ... |
| `apps/website/demo/demo-world.ts` | UpstreamChange, DemoFile, volume, writeDemoFiles, files, ... |
| `apps/website/demo/machine-view.ts` | isDocsMount, treeOf, path, resolve, isDangling, ... |
| `apps/website/demo/machine/memory-file-system.test.ts` | path, volume, setup, cwd |
| `apps/website/demo/machine/memory-file-system.ts` | target, target, cwd, copy, target, ... |
| `apps/website/demo/machine/memory-git.test.ts` | volume, world |
| `apps/website/demo/machine/memory-git.ts` | listWorktrees, makeMemoryGit, cwd, repositoryRoot, repositoryRoot, ... |
| `apps/website/demo/machine/memory-volume.ts` | node, MemoryVolume, path, mkdir, mode, ... |
| `evals/src/campaign-file.test.ts` | path, directory, withCampaign, campaign |
| `evals/src/docker-backend.test.ts` | agentInput, name, writeShippedBuiltins, skillText, name, ... |
| `packages/reader/src/figures/static-props.ts` | path, exists |
| `packages/reader/src/figures/tokens.test.ts` | base, file, compiler, path, readerStylesheet, ... |
| `packages/reader/src/server-boundary.test.ts` | root, fixture |
| `packages/reader/src/server.test.ts` | root, fixture |
| `scripts/build-release.ts` | source, target, copy |

## Connected Communities

- **. +2 dirs · locate** (8 cross-edges)
- **reader/src +18 dirs** (7 cross-edges)
- **src/figures +40 dirs** (5 cross-edges)
- **features/imports +19 dirs** (5 cross-edges)
- **platform/execution +3 dirs · rm** (3 cross-edges)
- **src/figures +18 dirs** (3 cross-edges)
- **cli/test +16 dirs** (2 cross-edges)
- **src/figures +2 dirs** (2 cross-edges)
- **cli/test +7 dirs** (1 cross-edges)
- **cli/test · parse** (1 cross-edges)
- **domain/bundles +14 dirs** (1 cross-edges)
- **features/imports +15 dirs** (1 cross-edges)
- **reader/src +15 dirs** (1 cross-edges)
- **cli/test +23 dirs** (1 cross-edges)
- **features/imports +43 dirs** (1 cross-edges)
- **demo/machine · volumeOver** (1 cross-edges)
- **features/reconciliation +28 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-758")
explore(operation:"context", task:"understand demo/machine +8 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
