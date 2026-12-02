---
name: gortex-reader-src-6-dirs
description: "Work in the reader/src +6 dirs area — 126 symbols across 15 files (56% cohesion)"
---

# reader/src +6 dirs

126 symbols | 15 files | 56% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/features/sources/unified-catalog.test.ts`
- `apps/cli/src/platform/execution/script-api-loader.test.ts`
- `apps/cli/test/import-safety.host.test.ts`
- `apps/cli/test/version.system.test.ts`
- `packages/reader/src/figures/check.test.ts`
- `packages/reader/src/figures/check.ts`
- `packages/reader/src/figures/layout-engine.browser.test.ts`
- `packages/reader/src/figures/static-props.ts`
- `packages/reader/src/host.test.ts`
- `packages/reader/src/host.ts`
- `packages/reader/src/icons/catalog-builder.ts`
- `packages/reader/src/icons/usage.ts`
- `packages/reader/src/project-corpus.ts`
- `packages/reader/src/source.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | all |
| `apps/cli/src/features/sources/unified-catalog.test.ts` | all |
| `apps/cli/src/platform/execution/script-api-loader.test.ts` | scratch, root, files |
| `apps/cli/test/import-safety.host.test.ts` | textsUnder, directories |
| `apps/cli/test/version.system.test.ts` | outfile, build, info |
| `packages/reader/src/figures/check.test.ts` | root, drawn, root, files, elements, ... |
| `packages/reader/src/figures/check.ts` | source, path, path, tree, componentCheck, ... |
| `packages/reader/src/figures/layout-engine.browser.test.ts` | modules, entries, directory, nested |
| `packages/reader/src/figures/static-props.ts` | drain, body, pending, from, specifier, ... |
| `packages/reader/src/host.test.ts` | files, root, fixture |
| `packages/reader/src/host.ts` | error, error, checkBrowserBuild, entry, BrowserBuild, ... |
| `packages/reader/src/icons/catalog-builder.ts` | icons, manifest, version, files, readLucidePackage, ... |
| `packages/reader/src/icons/usage.ts` | checkDocumentIcons, source, path |
| `packages/reader/src/project-corpus.ts` | entries, children, extension, documentImports, source, ... |
| `packages/reader/src/source.ts` | specifiers, specifier, implementation, actual, possibilities, ... |

## Connected Communities

- **src/figures +40 dirs** (33 cross-edges)
- **features/imports +43 dirs** (12 cross-edges)
- **domain/bundles +14 dirs** (5 cross-edges)
- **features/imports +19 dirs** (3 cross-edges)
- **evals/src +10 dirs** (3 cross-edges)
- **. +6 dirs · matchAll** (3 cross-edges)
- **reader/src +18 dirs** (2 cross-edges)
- **src/figures +18 dirs** (2 cross-edges)
- **src/figures · figureElements** (2 cross-edges)
- **reader/src +15 dirs** (2 cross-edges)
- **reader/src · resolveModule** (2 cross-edges)
- **cli/test +16 dirs** (2 cross-edges)
- **src/icons · iconElements** (2 cross-edges)
- **src/figures · treeFences** (1 cross-edges)
- **demo/machine +8 dirs** (1 cross-edges)
- **reader/src · scanImports** (1 cross-edges)
- **src/figures · staticValue** (1 cross-edges)
- **features/reconciliation +28 dirs** (1 cross-edges)
- **cli/src · push** (1 cross-edges)
- **cli/test +7 dirs** (1 cross-edges)
- **src/authoring · checkDocumentComponents** (1 cross-edges)
- **reader/src +7 dirs** (1 cross-edges)
- **cli/test +23 dirs** (1 cross-edges)
- **reader/src +5 dirs · findIndex** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-768")
explore(operation:"context", task:"understand reader/src +6 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
