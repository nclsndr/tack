---
name: gortex-features-imports-19-dirs
description: "Work in the features/imports +19 dirs area — 274 symbols across 42 files (57% cohesion)"
---

# features/imports +19 dirs

274 symbols | 42 files | 57% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/commands/index.ts`
- `apps/cli/src/cli/host/completion.ts`
- `apps/cli/src/cli/human/profile.ts`
- `apps/cli/src/cli/human/terminal-context.ts`
- `apps/cli/src/domain/identity/identity-schema.ts`
- `apps/cli/src/domain/profiles/profile-delivery.ts`
- `apps/cli/src/features/imports/import-candidates.ts`
- `apps/cli/src/features/imports/import-error.ts`
- `apps/cli/src/features/imports/import-location.ts`
- `apps/cli/src/features/imports/import-removal.ts`
- `apps/cli/src/features/imports/import-resolve.test.ts`
- `apps/cli/src/features/imports/import-resolve.ts`
- `apps/cli/src/features/imports/import-verdict.ts`
- `apps/cli/src/features/imports/import-write.ts`
- `apps/cli/src/features/imports/import.ts`
- `apps/cli/src/platform/execution/secrets.ts`
- `apps/cli/src/platform/execution/worker.ts`
- `apps/cli/src/platform/git/import-remote.ts`
- `apps/cli/src/services/exclusive-lock.test.ts`
- `apps/cli/src/services/import-remote.ts`
- `apps/cli/test/architecture-boundaries.repo.test.ts`
- `apps/cli/test/cli-explorer-edit.host.test.ts`
- `apps/cli/test/guidance-commands.repo.test.ts`
- `apps/cli/test/human-text.unit.test.ts`
- `apps/cli/test/human-views.unit.test.ts`
- `apps/cli/test/support/explorer.ts`
- `apps/cli/test/support/setup/git-isolation.ts`
- `apps/website/components/features-page/content.test.ts`
- `apps/website/components/llms-txt.ts`
- `apps/website/demo/agent-screen.ts`
- `apps/website/demo/demo-shell.ts`
- `apps/website/docs-pages.test.ts`
- `packages/reader/src/browser.ts`
- `packages/reader/src/checkout.ts`
- `packages/reader/src/figures/file-tree-model.ts`
- `packages/reader/src/figures/schema-model.ts`
- `packages/reader/src/navigation.ts`
- `packages/reader/src/source.ts`
- `scripts/build-recipe.ts`
- `scripts/gate-runtime.ts`
- `scripts/guidance-drift.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | slice, indexOf |
| `apps/cli/src/cli/commands/index.ts` | withoutHelpRequest, arguments_, terminator, kept, options, ... |
| `apps/cli/src/cli/host/completion.ts` | index, stateDirectoryOf, words |
| `apps/cli/src/cli/human/profile.ts` | targets, destinationText, arrow, style, note, ... |
| `apps/cli/src/cli/human/terminal-context.ts` | jsonRequestInArguments, end, arguments_, terminator |
| `apps/cli/src/domain/identity/identity-schema.ts` | withoutUncPrefix, hasPathAlias, path |
| `apps/cli/src/domain/profiles/profile-delivery.ts` | deliveryMemberName, address |
| `apps/cli/src/features/imports/import-candidates.ts` | prefix, folder, inside, Analysis, FolderContents, ... |
| `apps/cli/src/features/imports/import-error.ts` | code, ImportError |
| `apps/cli/src/features/imports/import-location.ts` | slash, body, text, urlSplit, schemeLength |
| `apps/cli/src/features/imports/import-removal.ts` | reference, matches, colon, known, only, ... |
| `apps/cli/src/features/imports/import-resolve.test.ts` | text, resolve, summary, resolved, parsed, ... |
| `apps/cli/src/features/imports/import-resolve.ts` | segments, scope, resolveRef, scope, refs, ... |
| `apps/cli/src/features/imports/import-verdict.ts` | shortRevision, revision |
| `apps/cli/src/features/imports/import-write.ts` | message, writeFailure |
| `apps/cli/src/features/imports/import.ts` | resolved, refName |
| `apps/cli/src/platform/execution/secrets.ts` | values, text, redactOwnedJson, redactDiagnostic, values, ... |
| `apps/cli/src/platform/execution/worker.ts` | diagnostic, error |
| `apps/cli/src/platform/git/import-remote.ts` | record, line, oid, parseTree, mode, ... |
| `apps/cli/src/services/exclusive-lock.test.ts` | get, target, key |
| `apps/cli/src/services/import-remote.ts` | RefListing, TreeEntry |
| `apps/cli/test/architecture-boundaries.repo.test.ts` | path, at, cycle, next, visit, ... |
| `apps/cli/test/cli-explorer-edit.host.test.ts` | framesOf, displayed |
| `apps/cli/test/guidance-commands.repo.test.ts` | scan, text |
| `apps/cli/test/human-text.unit.test.ts` | word, line, columnOf |
| `apps/cli/test/human-views.unit.test.ts` | marker, column, line |
| `apps/cli/test/support/explorer.ts` | state, quiet, frameLines, state, columns, ... |
| `apps/cli/test/support/setup/git-isolation.ts` | first, second, operands, command, args, ... |
| `apps/website/components/features-page/content.test.ts` | words, command, end, tackWords |
| `apps/website/components/llms-txt.ts` | index, rank, entry |
| `apps/website/demo/agent-screen.ts` | ReplySpan, spansOf, ReplyBlock, line, replyBlocks, ... |
| `apps/website/demo/demo-shell.ts` | chain, shellWords, segment, commonPrefix, partial, ... |
| `apps/website/docs-pages.test.ts` | tackWords, words, end, command |
| `packages/reader/src/browser.ts` | heading, blocks, root, sectionIds, id, ... |
| `packages/reader/src/checkout.ts` | parseHead, reference, head, value |
| `packages/reader/src/figures/file-tree-model.ts` | stripped, name, readBody, target, hash, ... |
| `packages/reader/src/figures/schema-model.ts` | dot, splitName, name |
| `packages/reader/src/navigation.ts` | below, root, folderAncestors, relativePath |
| `packages/reader/src/source.ts` | suffix, documentLink, url, routes, suffixAt, ... |
| `scripts/build-recipe.ts` | locked, lockfile, Lockfile, prefix, workspace, ... |
| `scripts/gate-runtime.ts` | error, name, finish, error, detail, ... |
| `scripts/guidance-drift.ts` | byPath, fenced, text, contracts, hits, ... |

## Entry Points

- `scripts/gate-runtime.ts::readerServesPage`

## Connected Communities

- **src/figures +40 dirs** (22 cross-edges)
- **features/imports +15 dirs** (13 cross-edges)
- **cli/src · join** (7 cross-edges)
- **scripts +10 dirs** (7 cross-edges)
- **cli/test +16 dirs** (7 cross-edges)
- **domain/bundles +14 dirs** (6 cross-edges)
- **reader/src +5 dirs · from** (5 cross-edges)
- **cli/test +12 dirs** (5 cross-edges)
- **reader/src +18 dirs** (5 cross-edges)
- **cli/human +17 dirs** (4 cross-edges)
- **src/figures +2 dirs** (4 cross-edges)
- **cli/test +23 dirs** (3 cross-edges)
- **reader/src +15 dirs** (3 cross-edges)
- **features/reconciliation +28 dirs** (3 cross-edges)
- **src/figures +18 dirs** (3 cross-edges)
- **features/imports +43 dirs** (3 cross-edges)
- **reader/src +5 dirs · findIndex** (2 cross-edges)
- **cli/test +7 dirs** (2 cross-edges)
- **cli/src · resolveDestinationSource** (2 cross-edges)
- **. +6 dirs · matchAll** (2 cross-edges)
- **reader/src +5 dirs · ReaderLayout** (1 cross-edges)
- **cli · makeStyle** (1 cross-edges)
- **cli · stepKey** (1 cross-edges)
- **evals/src +10 dirs** (1 cross-edges)
- **cli/src · pruneBuiltIns** (1 cross-edges)
- **website/demo +1 dirs** (1 cross-edges)
- **cli/src · canonicalLocation** (1 cross-edges)
- **imports/providers +4 dirs** (1 cross-edges)
- **scripts · tack** (1 cross-edges)
- **src/figures +3 dirs · querySelector** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-780")
explore(operation:"context", task:"understand features/imports +19 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"scripts/gate-runtime.ts::readerServesPage"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
