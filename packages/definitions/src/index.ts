export * from "./command/grammar.ts";
export {
  type CommandHelp,
  type HelpGroup,
  helpGroupTitles,
  type HelpNote,
  type HelpRow,
} from "./command/help.ts";
export {
  type CommandContext,
  type CommandImplementation,
  type CommandView,
  type Host,
  type ImplementedCommand,
  implementFor,
  type OutcomeBuilders,
  type OutcomeNotes,
  type OutcomeWarning,
  type PayloadsOf,
} from "./command/implementation.ts";
export { failureClassifications } from "./command/failure.ts";
export { invocationErrorCodes, InvocationIssue } from "./command/invocation-issue.ts";
export { selectorFlags, shellWord } from "./command/command-line.ts";
export {
  addressesUser,
  type AnyCommandSpec,
  type AnySpec,
  commandPathOf,
  type CommandSpec,
  defineCommand,
  defineFlagRequest,
  defineGroup,
  type FlagRequestSpec,
  type Grammar,
  type GroupSpec,
  type InputOf,
  type Owner,
  type Parsed,
  type PayloadSchemas,
  type SharedGrammar,
  type ValueSource,
} from "./command/spec.ts";
export {
  modeOf,
  type MutationMode,
  MutationModeSchema,
  type WriteReach,
} from "./command/write-reach.ts";

export * from "./docs/commands.ts";
export {
  type DocsCatalogView,
  type DocsEntryView,
  DocsHost,
  type DocsProjectView,
  type DocsStateReader,
  type MountStatus,
  type RecordedMount,
} from "./docs/host.ts";
export * from "./docs/payloads.ts";
export {
  isReaderCache,
  isReaderCacheOf,
  readerCacheDirectory,
  readerCacheDropped,
  readerCacheFolders,
  readerCacheLock,
  type ReaderCacheProject,
  readerCachesDirectory,
} from "./docs/reader-cache.ts";
export {
  ReaderEngineRpcs,
  ReaderEngineStartError,
  ReaderEngineStartSchema,
  ReaderProjectInputSchema,
} from "./docs/reader-engine.ts";
export {
  type ReviewBatch,
  ReviewBatchSchema,
  ReviewQuoteSchema,
  type ReviewSaved,
  ReviewSavedSchema,
} from "./docs/review.ts";
export * from "./docs/search.ts";
export * from "./docs/settings.ts";
export {
  DocsDestinationSchema,
  type DocsProjectSlice,
  DocsProjectSliceSchema,
  DocsResourceReferenceSchema,
} from "./docs/slice.ts";

export { plural, skippedCheck, sorted } from "./extension/doctor-checks.ts";
export { ExtensionFailure } from "./extension/failure.ts";
export { extensionDirectory, extensionsDirectory } from "./extension/folders.ts";
export {
  type ExtensionHost,
  type ExtensionOutcome,
  type ExtensionSession,
  type HostError,
  SessionStopped,
  type StateHandle,
} from "./extension/host.ts";
export { type ExtensionId, ExtensionIdSchema, extensionIds } from "./extension/ids.ts";
export type { ExtensionImplementation } from "./extension/implementation.ts";
export {
  builtinSourceIdOf,
  builtinSourceNames,
  type ExtensionManifest,
  extensionManifests,
  extensionOfBuiltinSource,
  extensionProjectFolder,
  fillsSlot,
  type PayloadRefusal,
  projectFoldersIn,
} from "./extension/manifests.ts";
export {
  MachineSlicesSchema,
  type ProjectSliceOf,
  ProjectSlicesSchema,
} from "./extension/slices.ts";
export type * from "./extension/slots.ts";
export { extensionSpecs } from "./extension/specs.ts";
export {
  everyOwnerLeftOut,
  ownersLeftOut,
  syncFlagEntries,
  syncFlagFields,
  syncFlags,
  type SyncFlags,
} from "./extension/sync-flags.ts";
export type * from "./extension/view-kit.ts";

export { profileParts } from "./profiles/parts.ts";

export * from "./scripts/commands.ts";
export * from "./scripts/declaration.ts";
export * from "./scripts/error-report.ts";
export * from "./scripts/history.ts";
export { ScriptsHost, type ScriptEntryView } from "./scripts/host.ts";
export * from "./scripts/run.ts";
export * from "./scripts/types-file.ts";

export type { SourceResource } from "./sources/resource.ts";
export {
  everyTargetIsPath,
  isPathSpelling,
  parseSourceTarget,
  type SourceTarget,
} from "./sources/target.ts";

export * from "./shared/index.ts";
