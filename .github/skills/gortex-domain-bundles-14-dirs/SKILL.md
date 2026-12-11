---
name: gortex-domain-bundles-14-dirs
description: "Work in the domain/bundles +14 dirs area — 173 symbols across 29 files (57% cohesion)"
---

# domain/bundles +14 dirs

173 symbols | 29 files | 57% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/commands/version-request.ts`
- `apps/cli/src/cli/human/plan.ts`
- `apps/cli/src/domain/bundles/bundle-codec.test.ts`
- `apps/cli/src/domain/bundles/bundle-codec.ts`
- `apps/cli/src/domain/bundles/bundle-error.ts`
- `apps/cli/src/domain/bundles/bundle-path.ts`
- `apps/cli/src/domain/bundles/bundle-refusal.test-support.ts`
- `apps/cli/src/domain/bundles/bundle-schema.ts`
- `apps/cli/src/domain/bundles/tar.ts`
- `apps/cli/src/domain/choices/dependency-resolution.ts`
- `apps/cli/src/domain/execution/execution-schema.ts`
- `apps/cli/src/features/check/check-paths.ts`
- `apps/cli/src/features/projects/checkout.ts`
- `apps/cli/src/features/reconciliation/reconciliation.ts`
- `apps/cli/src/features/sources/bundle-integrity.ts`
- `apps/cli/src/features/sources/resource-frontmatter.ts`
- `apps/website/components/landing/demo-explorer.tsx`
- `apps/website/components/landing/demo-links.tsx`
- `apps/website/components/landing/demo-workspace.tsx`
- `apps/website/demo/link-field.ts`
- `apps/website/demo/machine-view.ts`
- `packages/reader/examples/atlas/docs/reader-components.tsx`
- `packages/reader/src/figures/architecture-map-model.ts`
- `packages/reader/src/figures/architecture-map.tsx`
- `packages/reader/src/figures/schema.tsx`
- `packages/reader/src/figures/system.tsx`
- `packages/reader/src/icons/catalog.ts`
- `packages/reader/src/icons/usage.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | has |
| `apps/cli/src/cli/commands/version-request.ts` | help, arguments_, argument, end, requests, ... |
| `apps/cli/src/cli/human/plan.ts` | plan, kinds, notes, adapters, delivery, ... |
| `apps/cli/src/domain/bundles/bundle-codec.test.ts` | bad, listedEntries, listed |
| `apps/cli/src/domain/bundles/bundle-codec.ts` | codec, packBundle, invalidManifest, message, decodeContent, ... |
| `apps/cli/src/domain/bundles/bundle-error.ts` | BundleError |
| `apps/cli/src/domain/bundles/bundle-path.ts` | path, parts, checkBundlePath |
| `apps/cli/src/domain/bundles/bundle-refusal.test-support.ts` | result, refusalOf |
| `apps/cli/src/domain/bundles/bundle-schema.ts` | BundleContent |
| `apps/cli/src/domain/bundles/tar.ts` | bytes.catch |
| `apps/cli/src/domain/choices/dependency-resolution.ts` | requiredGroupKey, groupKey, group, retainBlockedChain |
| `apps/cli/src/domain/execution/execution-schema.ts` | code, stage, classifyRunFailure |
| `apps/cli/src/features/check/check-paths.ts` | firstVisit, kind, key, file |
| `apps/cli/src/features/projects/checkout.ts` | base, suffix, taken, name, folder, ... |
| `apps/cli/src/features/reconciliation/reconciliation.ts` | heldBackFor, blockers, evidence |
| `apps/cli/src/features/sources/bundle-integrity.ts` | manifest.catch |
| `apps/cli/src/features/sources/resource-frontmatter.ts` | dependencies, addresses, duplicateDependency, address, dependency |
| `apps/website/components/landing/demo-explorer.tsx` | next, rowClasses, open, Icon, indent, ... |
| `apps/website/components/landing/demo-links.tsx` | revision, ready, edges, fresh, previous, ... |
| `apps/website/components/landing/demo-workspace.tsx` | dispatch, path, sections, open, edges, ... |
| `apps/website/demo/link-field.ts` | current, previous, kept, known, keepOrder, ... |
| `apps/website/demo/machine-view.ts` | linkEdges, LinkEdge, nextFreshLinks, previous, edges, ... |
| `packages/reader/examples/atlas/docs/reader-components.tsx` | ServiceState |
| `packages/reader/src/figures/architecture-map-model.ts` | id, known |
| `packages/reader/src/figures/architecture-map.tsx` | other, inkOf, id, single, direction |
| `packages/reader/src/figures/schema.tsx` | from, name, to, relation, table |
| `packages/reader/src/figures/system.tsx` | id, node, id, node, link, ... |
| `packages/reader/src/icons/catalog.ts` | IconNameFinding, name, iconNameFinding, name, iconNameIssue, ... |
| `packages/reader/src/icons/usage.ts` | iconIssues, uses |

## Entry Points

- `apps/website/components/landing/demo-workspace.tsx::DemoWorkspace`

## Connected Communities

- **src/figures +40 dirs** (16 cross-edges)
- **features/imports +43 dirs** (8 cross-edges)
- **features/reconciliation +28 dirs** (6 cross-edges)
- **src/figures +18 dirs** (6 cross-edges)
- **cli/test +16 dirs** (5 cross-edges)
- **features/imports +15 dirs** (4 cross-edges)
- **features/imports +19 dirs** (4 cross-edges)
- **demo/machine +8 dirs** (3 cross-edges)
- **cli/test +23 dirs** (2 cross-edges)
- **domain/bundles +1 dirs · packTar** (2 cross-edges)
- **website/demo · opensByDefault** (2 cross-edges)
- **cli/human +17 dirs** (1 cross-edges)
- **cli/test +12 dirs** (1 cross-edges)
- **website · homeRelative** (1 cross-edges)
- **reader/src +15 dirs** (1 cross-edges)
- **domain/bundles +1 dirs · unpackTarGzip** (1 cross-edges)
- **src/figures +3 dirs · querySelector** (1 cross-edges)
- **reader/src +5 dirs · from** (1 cross-edges)
- **features/profiles +7 dirs** (1 cross-edges)
- **src/figures +2 dirs** (1 cross-edges)
- **cli · startsWith** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-789")
explore(operation:"context", task:"understand domain/bundles +14 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"apps/website/components/landing/demo-workspace.tsx::DemoWorkspace"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
