---
name: gortex-reader-src-15-dirs
description: "Work in the reader/src +15 dirs area — 167 symbols across 36 files (61% cohesion)"
---

# reader/src +15 dirs

167 symbols | 36 files | 61% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/envelope/public-outcome.ts`
- `apps/cli/src/cli/human/view.ts`
- `apps/cli/src/domain/bundles/bundle-codec.ts`
- `apps/cli/src/domain/state/state-codec-round-trip.test.ts`
- `apps/cli/src/features/guides/authoring-schema.ts`
- `apps/cli/src/features/guides/tack-yaml-guide.ts`
- `apps/cli/src/features/imports/import-destination.ts`
- `apps/cli/src/features/imports/import-verdict.ts`
- `apps/cli/src/features/imports/imports-section.ts`
- `apps/cli/src/features/reconciliation/sources-skill.test.ts`
- `apps/cli/src/features/sources/source-scaffold.test.ts`
- `apps/cli/src/platform/execution/execution.test.ts`
- `apps/cli/src/platform/execution/script-api-hooks.ts`
- `apps/cli/src/platform/execution/script-api-loader.ts`
- `apps/cli/test/import-sync.host.test.ts`
- `apps/cli/test/source-authoring.host.test.ts`
- `apps/cli/test/version-lockstep.repo.test.ts`
- `apps/website/demo/demo-world.ts`
- `evals/src/bridge.test.ts`
- `evals/src/docker-backend.test.ts`
- `evals/src/docker-backend.ts`
- `evals/src/drivers.test.ts`
- `evals/src/drivers.ts`
- `evals/src/main.test.ts`
- `packages/reader/src/config.ts`
- `packages/reader/src/engine.ts`
- `packages/reader/src/icons/catalog-builder.ts`
- `packages/reader/src/icons/collect.ts`
- `packages/reader/src/page-proxy.ts`
- `packages/reader/src/react.test-support.test.ts`
- `packages/reader/src/reader-files.ts`
- `packages/reader/src/routes.ts`
- `packages/reader/src/server.test.ts`
- `packages/reader/src/source.ts`
- `scripts/gate-runtime.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | stringify |
| `apps/cli/src/cli/envelope/public-outcome.ts` | diagnosticKey, canonicalizeJson, value, diagnostic, envelope, ... |
| `apps/cli/src/cli/human/view.ts` | flat, detailsText, entries, details, isPrimitive, ... |
| `apps/cli/src/domain/bundles/bundle-codec.ts` | canonical, value |
| `apps/cli/src/domain/state/state-codec-round-trip.test.ts` | document, fileText |
| `apps/cli/src/features/guides/authoring-schema.ts` | document, authoringJsonSchema |
| `apps/cli/src/features/guides/tack-yaml-guide.ts` | indent, value, tackYamlSchemaGuide, items, inline, ... |
| `apps/cli/src/features/imports/import-destination.ts` | skillFolderPath, name, folder |
| `apps/cli/src/features/imports/import-verdict.ts` | excludedDirectory, include, name, declarationSelects, folder, ... |
| `apps/cli/src/features/imports/imports-section.ts` | dropOptionalUndefined, record |
| `apps/cli/src/features/reconciliation/sources-skill.test.ts` | handbookYaml, body |
| `apps/cli/src/features/sources/source-scaffold.test.ts` | configOf, declaration |
| `apps/cli/src/platform/execution/execution.test.ts` | path, markReady |
| `apps/cli/src/platform/execution/script-api-hooks.ts` | scriptApiHook, bun, apiUrl, contents, installScriptApi, ... |
| `apps/cli/src/platform/execution/script-api-loader.ts` | received, initialize, ScriptApiLoaderData |
| `apps/cli/test/import-sync.host.test.ts` | Unit, involvesBrain, entry |
| `apps/cli/test/source-authoring.host.test.ts` | config, declaration |
| `apps/cli/test/version-lockstep.repo.test.ts` | Versions, root, lock, path, path, ... |
| `apps/website/demo/demo-world.ts` | skill, description, name, body |
| `evals/src/bridge.test.ts` | invoke, invoke, invoke, body, token |
| `evals/src/docker-backend.test.ts` | claudeResult, fields |
| `evals/src/docker-backend.ts` | bridge.onCommand, command |
| `evals/src/drivers.test.ts` | text, claudeResult, fields, userLine |
| `evals/src/drivers.ts` | text, followUps, codex.invocation, first, claude.invocation, ... |
| `evals/src/main.test.ts` | options, savedCampaign, fixture, plan, result |
| `packages/reader/src/config.ts` | preset, customization, Preset |
| `packages/reader/src/engine.ts` | boot, plugins.addPages, checkout, themeSource, loadedResources, ... |
| `packages/reader/src/icons/catalog-builder.ts` | aliases, list, iconCatalogSource, lucideIconsDirectory, lucide, ... |
| `packages/reader/src/icons/collect.ts` | iconModuleSource, names, iconsDirectory |
| `packages/reader/src/page-proxy.ts` | directory, pages, writePageProxies, documents, ReaderPage, ... |
| `packages/reader/src/react.test-support.test.ts` | update, Settable, text, setText |
| `packages/reader/src/reader-files.ts` | name, readerFile, base |
| `packages/reader/src/routes.ts` | checkout, revision, Status, body, statusOf, ... |
| `packages/reader/src/server.test.ts` | action, body, post |
| `packages/reader/src/source.ts` | files, paths, documents, sourceBlocksDigest |
| `scripts/gate-runtime.ts` | writeFixture, args, cwd, git, path, ... |

## Connected Communities

- **src/figures +40 dirs** (22 cross-edges)
- **features/imports +43 dirs** (15 cross-edges)
- **features/reconciliation +28 dirs** (5 cross-edges)
- **evals/src +10 dirs** (5 cross-edges)
- **cli/test +16 dirs** (3 cross-edges)
- **reader/src +6 dirs** (2 cross-edges)
- **cli/src · join** (2 cross-edges)
- **src/figures +18 dirs** (2 cross-edges)
- **features/imports +19 dirs** (2 cross-edges)
- **domain/bundles +14 dirs** (2 cross-edges)
- **features/imports +15 dirs** (2 cross-edges)
- **scripts +10 dirs** (1 cross-edges)
- **cli/human +17 dirs** (1 cross-edges)
- **cli/src · walk** (1 cross-edges)
- **cli/test +7 dirs** (1 cross-edges)
- **reader/src +7 dirs** (1 cross-edges)
- **reader/src · DocumentIndex** (1 cross-edges)
- **reader/src +1 dirs · route** (1 cross-edges)
- **reader/src · checkoutAt** (1 cross-edges)
- **cli/src · argvLine** (1 cross-edges)
- **features/profiles +7 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-788")
explore(operation:"context", task:"understand reader/src +15 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
