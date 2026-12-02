import type {
  ExtensionId,
  KindEntry,
  MountRequests,
  MountScope,
  SlotProject,
  SourceMount,
} from "@tackup/definitions";
import type { Effect, FileSystem, Path } from "effect";
import type { CheckFinding } from "../../domain/check/check-schema.ts";
import type { DoctorCheck } from "../../domain/doctor/doctor-schema.ts";
import type { StatusProject, StatusReport } from "../../domain/status/status-schema.ts";
import type { Destination } from "../../services/destination.ts";
import type { RunHistory } from "../../services/execution-platform.ts";
import type { ReaderCorpus } from "../../services/reader-corpus.ts";
import type { Source } from "../sources/source.ts";
import type {
  StateConfigurationError,
  StateCorruptError,
  StateFormatUnsupportedError,
  StateNotInitializedError,
  StateOptions,
  StateStorageError,
  StateStore,
} from "../../services/state-store.ts";

/**
 * A rule `tack check` runs on each Markdown page it finds, as an extension contributes it. It
 * returns observations without executing authored content.
 */
export type PageRule = {
  readonly name: string;
  readonly inspect: (
    file: string,
  ) => Effect.Effect<
    { readonly details: ReadonlyArray<string>; readonly findings: ReadonlyArray<CheckFinding> },
    never,
    ReaderCorpus | FileSystem.FileSystem | Path.Path
  >;
};

/** Builds the argv of a suggested command, carrying the operator's state directory. */
export type NextCommand = (argv: ReadonlyArray<string>) => ReadonlyArray<string>;

/**
 * What one extension contributes to the core's slots. The core calls a contribution only while
 * the state enables its extension; each slot it leaves out is one the extension does not fill.
 */
export type ExtensionSlots<Id extends ExtensionId = ExtensionId> = {
  readonly id: Id;
  /**
   * Sync and refresh: the mounts each active project wants, from its slice and the catalog. The
   * core plans them against the mounts it recorded for the extension, writes them and journals
   * them with the extension as owner.
   */
  mountRequests?(
    this: void,
    input: {
      readonly projects: ReadonlyArray<SlotProject<Id>>;
      readonly entries: ReadonlyArray<KindEntry>;
      readonly scope: MountScope;
    },
  ): MountRequests;
  /** The sources skill: the folders a project mounts, which its section of each source lists. */
  sourceMounts?(this: void, project: SlotProject<Id>): ReadonlyArray<SourceMount>;
  /** Status: the fields the extension adds to one project of the report. */
  statusProject?(this: void, project: SlotProject<Id>): Pick<StatusProject, "docsDestination">;
  /** `tack check`: the rules the extension runs on each Markdown page the check finds. */
  readonly checkRules?: ReadonlyArray<PageRule>;
  /** Doctor: the extension's checks, joined to the core's after its own; it reads the state. */
  readonly doctorChecks?: (
    stateOptions: StateOptions,
    status: StatusReport,
    next: NextCommand,
  ) => Effect.Effect<
    ReadonlyArray<DoctorCheck>,
    | StateConfigurationError
    | StateCorruptError
    | StateFormatUnsupportedError
    | StateNotInitializedError
    | StateStorageError,
    | Destination
    | FileSystem.FileSystem
    | Path.Path
    | ReaderCorpus
    | RunHistory
    | Source
    | StateStore
  >;
};
