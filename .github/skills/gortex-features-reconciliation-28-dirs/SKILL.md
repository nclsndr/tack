---
name: gortex-features-reconciliation-28-dirs
description: "Work in the features/reconciliation +28 dirs area — 643 symbols across 79 files (73% cohesion)"
---

# features/reconciliation +28 dirs

643 symbols | 79 files | 73% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `apps/cli/src/cli/commands/adapter.ts`
- `apps/cli/src/cli/explorer/activity.ts`
- `apps/cli/src/cli/explorer/copy-editor.ts`
- `apps/cli/src/cli/explorer/editor.test.ts`
- `apps/cli/src/cli/explorer/entries.ts`
- `apps/cli/src/cli/explorer/membership-entries.ts`
- `apps/cli/src/cli/explorer/profile-editor.ts`
- `apps/cli/src/cli/host/completion.ts`
- `apps/cli/src/cli/human/catalog.ts`
- `apps/cli/src/cli/human/import-views.ts`
- `apps/cli/src/cli/human/inspection-lists.ts`
- `apps/cli/src/cli/human/profile.ts`
- `apps/cli/src/cli/human/removal-views.test.ts`
- `apps/cli/src/cli/human/style.ts`
- `apps/cli/src/domain/agents/agent-adapter.ts`
- `apps/cli/src/domain/check/check-schema.ts`
- `apps/cli/src/domain/choices/builtin.ts`
- `apps/cli/src/domain/choices/choice-schema.ts`
- `apps/cli/src/domain/choices/dependency-resolution.test.ts`
- `apps/cli/src/domain/choices/dependency-resolution.ts`
- `apps/cli/src/domain/choices/selection.test.ts`
- `apps/cli/src/domain/choices/selection.ts`
- `apps/cli/src/domain/docs/docs-schema.ts`
- `apps/cli/src/domain/identity/ordering.ts`
- `apps/cli/src/domain/imports/import-schema.ts`
- `apps/cli/src/domain/links/managed-link-schema.ts`
- `apps/cli/src/domain/profiles/inventory-collisions.test.ts`
- `apps/cli/src/domain/profiles/portable-profile.ts`
- `apps/cli/src/domain/profiles/portable-source-name.test.ts`
- `apps/cli/src/domain/profiles/portable-source-name.ts`
- `apps/cli/src/domain/profiles/profile-application.ts`
- `apps/cli/src/domain/profiles/profile-closure.ts`
- `apps/cli/src/domain/profiles/profile-policy.ts`
- `apps/cli/src/domain/profiles/profile-schema.ts`
- `apps/cli/src/domain/reconciliation/reconciliation-schema.ts`
- `apps/cli/src/domain/resources/kinds.ts`
- `apps/cli/src/domain/sources/catalog-report.test.ts`
- `apps/cli/src/domain/sources/catalog-schema.ts`
- `apps/cli/src/domain/sources/declaration-facts.test.ts`
- `apps/cli/src/domain/state/state-codec.test.ts`
- `apps/cli/src/domain/state/state-codec.ts`
- `apps/cli/src/domain/state/state-intent.ts`
- `apps/cli/src/features/choices/choice.test.ts`
- `apps/cli/src/features/choices/choice.ts`
- `apps/cli/src/features/imports/import-reach.test.ts`
- `apps/cli/src/features/imports/import-reach.ts`
- `apps/cli/src/features/imports/import-resolve.ts`
- `apps/cli/src/features/imports/import-verdicts.test.ts`
- `apps/cli/src/features/profiles/bundle-retention.ts`
- `apps/cli/src/features/profiles/bundle-source.ts`
- `apps/cli/src/features/profiles/profile-copy.ts`
- `apps/cli/src/features/profiles/profile-target.ts`
- `apps/cli/src/features/projects/project.ts`
- `apps/cli/src/features/reconciliation/directory-alias.test.ts`
- `apps/cli/src/features/reconciliation/linked-for-user.ts`
- `apps/cli/src/features/reconciliation/reconcile-command.ts`
- `apps/cli/src/features/reconciliation/reconciliation-application.test.ts`
- `apps/cli/src/features/reconciliation/reconciliation-batch.test.ts`
- `apps/cli/src/features/reconciliation/reconciliation-stale-plan.test.ts`
- `apps/cli/src/features/reconciliation/reconciliation.test.ts`
- `apps/cli/src/features/reconciliation/reconciliation.ts`
- `apps/cli/src/features/reconciliation/sources-skill.ts`
- `apps/cli/src/features/removal/project-removal.ts`
- `apps/cli/src/features/removal/removal-apply.ts`
- `apps/cli/src/features/removal/source-removal.ts`
- `apps/cli/src/features/sources/catalog.ts`
- `apps/cli/src/features/sources/resource-declarations.test.ts`
- `apps/cli/src/features/sources/resource-frontmatter.ts`
- `apps/cli/src/features/sources/resource-reference.ts`
- `apps/cli/src/features/sources/unified-catalog.test.ts`
- `apps/cli/src/features/status/status-agreement.test.ts`
- `apps/cli/src/features/status/status.ts`
- `apps/cli/src/platform/git/import-remote.test.ts`
- `apps/cli/test/check-paths.host.test.ts`
- `apps/cli/test/profile-apply.host.test.ts`
- `apps/cli/test/profile-bundle-application.host.test.ts`
- `apps/cli/test/support/import-world.ts`
- `scripts/benchmark-release.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | values, sort |
| `apps/cli/src/cli/commands/adapter.ts` | decodeAdapters, adapters |
| `apps/cli/src/cli/explorer/activity.ts` | profileActivity, destination, membersOf, state, user, ... |
| `apps/cli/src/cli/explorer/copy-editor.ts` | closure, change, addresses, staged, members, ... |
| `apps/cli/src/cli/explorer/editor.test.ts` | name, address, sourceRegistrationId |
| `apps/cli/src/cli/explorer/entries.ts` | destinations, editing, edited, addressText, editing, ... |
| `apps/cli/src/cli/explorer/membership-entries.ts` | TaggedMember, builtinSources, direct, entries, catalog, ... |
| `apps/cli/src/cli/explorer/profile-editor.ts` | namespace, retained, label, pending, inventory, ... |
| `apps/cli/src/cli/host/completion.ts` | values, sorted |
| `apps/cli/src/cli/human/catalog.ts` | tagsOf, resource |
| `apps/cli/src/cli/human/import-views.ts` | reach |
| `apps/cli/src/cli/human/inspection-lists.ts` | namespaceTitle, group, groupByNamespace, choice, groups, ... |
| `apps/cli/src/cli/human/profile.ts` | members |
| `apps/cli/src/cli/human/removal-views.test.ts` | plan, extra, actions, sorted, removalPlan, ... |
| `apps/cli/src/cli/human/style.ts` | source, source, registrationId, registrationId |
| `apps/cli/src/domain/agents/agent-adapter.ts` | adapter, agentAdapterDescriptor |
| `apps/cli/src/domain/check/check-schema.ts` | items, unique, makeCheckReport, checks, CheckReport, ... |
| `apps/cli/src/domain/choices/builtin.ts` | isBuiltinSkill, entry |
| `apps/cli/src/domain/choices/choice-schema.ts` | resource, kindAndNameKey, choiceNamespaceIdentity, UserLinkedExclude, Choice, ... |
| `apps/cli/src/domain/choices/dependency-resolution.test.ts` | namespace, options, quarantine, registrationId, dependsOn, ... |
| `apps/cli/src/domain/choices/dependency-resolution.ts` | excluded, groupKey, optionalDependencies, DependencyLookupFailure, entries, ... |
| `apps/cli/src/domain/choices/selection.test.ts` | select, entry, choice, choices, activation, ... |
| `apps/cli/src/domain/choices/selection.ts` | entries, compatibilityFor, catalogAddresses, InitialSelection, sortedEntries, ... |
| `apps/cli/src/domain/docs/docs-schema.ts` | records, docsPendingRemovalsOf |
| `apps/cli/src/domain/identity/ordering.ts` | keyOf, seen, A, values, compareCodeUnits, ... |
| `apps/cli/src/domain/imports/import-schema.ts` | ImportReach |
| `apps/cli/src/domain/links/managed-link-schema.ts` | managedLinkDestinationIdentity, evidence, managedLinkTargetNamespace, target |
| `apps/cli/src/domain/profiles/inventory-collisions.test.ts` | sourceRegistrationId, kind, address |
| `apps/cli/src/domain/profiles/portable-profile.ts` | requirements, portableProfile, catalog, address, ownerId, ... |
| `apps/cli/src/domain/profiles/portable-source-name.test.ts` | Source |
| `apps/cli/src/domain/profiles/portable-source-name.ts` | owner, sourceId, label, portableSourceName, catalog |
| `apps/cli/src/domain/profiles/profile-application.ts` | state, selection, retainedProfileSelection, state, profileApplicationFor, ... |
| `apps/cli/src/domain/profiles/profile-closure.ts` | entries, catalog, direct, keys, profileDependencyClosure |
| `apps/cli/src/domain/profiles/profile-policy.ts` | profileControlledAddresses, catalog, addresses, A, builtinSources |
| `apps/cli/src/domain/profiles/profile-schema.ts` | Profile, ProfileMember |
| `apps/cli/src/domain/reconciliation/reconciliation-schema.ts` | NamespaceDependencyResolution |
| `apps/cli/src/domain/resources/kinds.ts` | Value, hasActivation, value |
| `apps/cli/src/domain/sources/catalog-report.test.ts` | overrides, catalog |
| `apps/cli/src/domain/sources/catalog-schema.ts` | catalogSelectableEntries, LinkableCatalogEntry, address, Catalog, ResourceAddress, ... |
| `apps/cli/src/domain/sources/declaration-facts.test.ts` | index, codes |
| `apps/cli/src/domain/state/state-codec.test.ts` | state, failsEncoding |
| `apps/cli/src/domain/state/state-codec.ts` | A, byKey, key, encodeState, input, ... |
| `apps/cli/src/domain/state/state-intent.ts` | state, allChoices |
| `apps/cli/src/features/choices/choice.test.ts` | projectNamespace, address, choice, name, namespace, ... |
| `apps/cli/src/features/choices/choice.ts` | choices, identity, catalog, choicesFrom, state, ... |
| `apps/cli/src/features/imports/import-reach.test.ts` | fixed, name, pdf, root, inventory, ... |
| `apps/cli/src/features/imports/import-reach.ts` | noAdapters, decided, projects, directoryPath, delivery, ... |
| `apps/cli/src/features/imports/import-resolve.ts` | head, names, wanted, refs, close, ... |
| `apps/cli/src/features/imports/import-verdicts.test.ts` | T, name, world, folder, files, ... |
| `apps/cli/src/features/profiles/bundle-retention.ts` | message, fail |
| `apps/cli/src/features/profiles/bundle-source.ts` | declare.script, entry, declare.docs, entry, relative, ... |
| `apps/cli/src/features/profiles/profile-copy.ts` | ProfileAdoptRequest |
| `apps/cli/src/features/profiles/profile-target.ts` | withProfileApplication, canonical, state, application, value |
| `apps/cli/src/features/projects/project.ts` | normalizeTargetSelection, selection |
| `apps/cli/src/features/reconciliation/directory-alias.test.ts` | owner, entry |
| `apps/cli/src/features/reconciliation/linked-for-user.ts` | choices, linkedForUser, sharesName, linked, address, ... |
| `apps/cli/src/features/reconciliation/reconcile-command.ts` | PreparedReconciliation |
| `apps/cli/src/features/reconciliation/reconciliation-application.test.ts` | options, name, address, owner, replan, ... |
| `apps/cli/src/features/reconciliation/reconciliation-batch.test.ts` | entries, World, addresses, SkillAddress, state, ... |
| `apps/cli/src/features/reconciliation/reconciliation-stale-plan.test.ts` | plan, managedLinks, selected |
| `apps/cli/src/features/reconciliation/reconciliation.test.ts` | SkillAddress |
| `apps/cli/src/features/reconciliation/reconciliation.ts` | catalog, resolutions, plannedManagedLinks, NamespacePlanInput, builtinRegistrations, ... |
| `apps/cli/src/features/reconciliation/sources-skill.ts` | selections, SourcesSkill, withGeneratedSkills, PlannedSourcesSkills, skills |
| `apps/cli/src/features/removal/project-removal.ts` | ProjectRemovalPlan |
| `apps/cli/src/features/removal/removal-apply.ts` | ledger, extension.changes |
| `apps/cli/src/features/removal/source-removal.ts` | SourceRemovalPlan |
| `apps/cli/src/features/sources/catalog.ts` | left, right, entryOrder |
| `apps/cli/src/features/sources/resource-declarations.test.ts` | quarantines, catalog |
| `apps/cli/src/features/sources/resource-frontmatter.ts` | ParsedSkillDocument |
| `apps/cli/src/features/sources/resource-reference.ts` | sourceQualifier, sourceId, catalog, source |
| `apps/cli/src/features/sources/unified-catalog.test.ts` | catalog, identities |
| `apps/cli/src/features/status/status-agreement.test.ts` | right, left, byPath |
| `apps/cli/src/features/status/status.ts` | inspections, resolution, project, retained, selection, ... |
| `apps/cli/src/platform/git/import-remote.test.ts` | directories, checkedOut |
| `apps/cli/test/check-paths.host.test.ts` | file, fs.readDirectory |
| `apps/cli/test/profile-apply.host.test.ts` | failed.symlink |
| `apps/cli/test/profile-bundle-application.host.test.ts` | failed.symlink |
| `apps/cli/test/support/import-world.ts` | before, changedPaths, after |
| `scripts/benchmark-release.ts` | samples, sorted, stats |

## Connected Communities

- **src/figures +40 dirs** (80 cross-edges)
- **domain/bundles +14 dirs** (31 cross-edges)
- **features/imports +43 dirs** (25 cross-edges)
- **cli/test +23 dirs** (14 cross-edges)
- **reader/src +18 dirs** (8 cross-edges)
- **src/figures +18 dirs** (8 cross-edges)
- **cli/explorer +1 dirs · folderSummary** (6 cross-edges)
- **reader/src +15 dirs** (5 cross-edges)
- **cli/src · stagedState** (5 cross-edges)
- **cli/test +16 dirs** (4 cross-edges)
- **features/imports +19 dirs** (3 cross-edges)
- **cli/src · isSelectableAddress** (2 cross-edges)
- **features/imports +15 dirs** (2 cross-edges)
- **cli/src · managedLinksOf** (2 cross-edges)
- **cli/src · deliversKind** (2 cross-edges)
- **. +2 dirs · locate** (2 cross-edges)
- **cli/human +2 dirs · projectMonogram** (1 cross-edges)
- **cli/src · isEntryOfKind** (1 cross-edges)
- **cli/test +3 dirs** (1 cross-edges)
- **reader/src +6 dirs** (1 cross-edges)
- **cli · initialExplorerState** (1 cross-edges)
- **reader/src +5 dirs · from** (1 cross-edges)
- **cli · runtimeFixture** (1 cross-edges)
- **cli/src · join** (1 cross-edges)
- **domain/choices** (1 cross-edges)
- **features/profiles +7 dirs** (1 cross-edges)
- **cli/explorer · actionLine** (1 cross-edges)
- **src/domain · isLinkableKind** (1 cross-edges)
- **cli · editor.apply** (1 cross-edges)
- **cli/src · decodeState** (1 cross-edges)
- **cli/test +12 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-204")
explore(operation:"context", task:"understand features/reconciliation +28 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
