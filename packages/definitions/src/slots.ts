import type { Effect } from "effect";
import type { HostError, StateHandle } from "./docs-host.ts";
import type { ExtensionId, ProjectSlicesSchema } from "./extensions.ts";
import type { ExtensionFailure } from "./failure.ts";

/** The part of one project record an extension owns, as its slice schema decodes it. */
export type ProjectSliceOf<Id extends ExtensionId> = (typeof ProjectSlicesSchema.Type)[Id];

/** One resource of a source, by its registration and its name. */
export type SourceResource = { readonly sourceRegistrationId: string; readonly name: string };

/** One project as a slot sees it: its name, its active roots and the extension's part of it. */
export type SlotProject<Id extends ExtensionId> = {
  readonly name: string;
  readonly roots: ReadonlyArray<string>;
  /** The extension's stored slice of the project; absent when the project has none. */
  readonly slice: ProjectSliceOf<Id> | undefined;
  /**
   * The resources of the extension's kinds a fixed profile application gives the project, which
   * replace its own choices; absent when no profile is applied to it.
   */
  readonly fixed: ReadonlyArray<SourceResource> | undefined;
  /**
   * The resources of the extension's kinds that the project's enabled profile layers bring, which
   * join its own choices; a fixed application replaces them too.
   */
  readonly layered: ReadonlyArray<SourceResource>;
};

/** One healthy catalog entry of a kind the extension owns. */
export type KindEntry = SourceResource & {
  readonly kind: string;
  /** The folder of the entry in its source checkout. */
  readonly directoryPath: string;
};

/** Limits planned mounts to one project, one source, or both; omitted, every one is planned. */
export type MountScope = {
  readonly projectName?: string;
  /** The registration of the one source whose mounts are planned, as `sync --source` names it. */
  readonly sourceRegistrationId?: string;
};

/** One mount an extension asks for: a folder of a source, linked under one project root. */
export type MountRequest = {
  readonly projectName: string;
  readonly root: string;
  readonly resource: SourceResource;
  /** Where the mount goes under the root, as path segments. */
  readonly destination: ReadonlyArray<string>;
  readonly sourceDirectoryPath: string;
};

/** Something that keeps a mount an extension wants from being planned. */
export type MountRequestIssue = {
  readonly code: string;
  readonly message: string;
  readonly subject: { readonly resource: SourceResource };
};

/**
 * The mounts an extension wants. The core plans them against the mounts it recorded for the
 * extension: a recorded mount no longer requested is removed, unless its resource is retained.
 */
export type MountRequests = {
  readonly requests: ReadonlyArray<MountRequest>;
  readonly issues: ReadonlyArray<MountRequestIssue>;
  /** Resources whose recorded mounts stay while they are unavailable. */
  readonly retained: ReadonlyArray<SourceResource>;
};

/** One folder a project mounts from a source, as its path from the project root. */
export type SourceMount = SourceResource & { readonly path: string };

/** One finding a page rule of `tack check` reports, at a line of the page. */
export type SlotFinding = {
  readonly code: string;
  readonly severity: "error" | "warning";
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly remedy?: string;
  /** The commands the remedy names, each as argv starting with `tack`. */
  readonly next?: ReadonlyArray<ReadonlyArray<string>>;
};

/**
 * A rule `tack check` runs on each Markdown page it finds, as an extension contributes it. It
 * returns observations without executing authored content.
 */
export type PageRule<R = never> = {
  readonly name: string;
  readonly inspect: (
    file: string,
  ) => Effect.Effect<
    { readonly details: ReadonlyArray<string>; readonly findings: ReadonlyArray<SlotFinding> },
    never,
    R
  >;
};

/** One health check an extension adds to `tack doctor`, under the extension's own ID. */
export type SlotDoctorCheck<Id extends ExtensionId = ExtensionId> = {
  readonly id: Id;
  readonly outcome: "ok" | "warning" | "failed" | "skipped";
  /** What the check found, in one sentence. */
  readonly message: string;
  /** Who or what the check is about, such as project names, in code-unit order. */
  readonly subjects?: ReadonlyArray<string>;
  /** The command that addresses the first observed cause, as argv starting with `tack`. */
  readonly next?: ReadonlyArray<string>;
};

/** A catalog entry of an extension's kind as an explorer row opens it. */
export type ExplorerResource = KindEntry & {
  readonly sourcePath: string;
  /** The reader configuration a docs entry declares. */
  readonly readerConfig?: { readonly kind: "source"; readonly path: string } | undefined;
};

/** One staged change of a project: a resource, and whether the project holds it afterwards. */
export type StagedAttachment = { readonly resource: SourceResource; readonly attached: boolean };

/** One explorer change an extension stores: attaching or detaching one of its resources. */
type ExplorerChange<R> = (
  this: void,
  state: StateHandle,
  projectName: string,
  reference: string,
) => Effect.Effect<void, ExtensionFailure | HostError, R>;

/**
 * The explorer rows of an extension's kinds, which a project attaches or detaches. The session
 * stages changes in memory; the extension's own use cases store them.
 */
export type ExplorerSlot<Id extends ExtensionId, R> = {
  /** The resources of its kinds a project holds. */
  attached(this: void, project: SlotProject<Id>): ReadonlyArray<SourceResource>;
  /** The project's slice with staged changes, which a preview plans and nothing stores. */
  staged(
    this: void,
    project: SlotProject<Id>,
    changes: ReadonlyArray<StagedAttachment>,
  ): NonNullable<ProjectSliceOf<Id>>;
  readonly attach: ExplorerChange<R>;
  readonly detach: ExplorerChange<R>;
  /** The lines an opened row shows; a resource it cannot read is one of them. */
  preview(this: void, resource: ExplorerResource): Effect.Effect<ReadonlyArray<string>, never, R>;
};

/** Builds the argv of a suggested command, carrying the operator's state directory. */
export type NextCommand = (argv: ReadonlyArray<string>) => ReadonlyArray<string>;

/**
 * What one extension contributes to the core's slots. The core calls a contribution only while
 * the state enables its extension; each slot it leaves out is one the extension does not fill. `R`
 * names the services its rules and checks use, which the core provides.
 */
export type ExtensionSlots<Id extends ExtensionId = ExtensionId, R = never> = {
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
  statusProject?(this: void, project: SlotProject<Id>): { readonly docsDestination?: string };
  /** `tack check`: the rules the extension runs on each Markdown page the check finds. */
  readonly checkRules?: ReadonlyArray<PageRule<R>>;
  /** Explorer: the rows of the extension's kinds. */
  readonly explorer?: ExplorerSlot<Id, R>;
  /**
   * Doctor: the extension's checks, joined to the core's after its own. It reads the state, and
   * the report names the projects the core observed.
   */
  readonly doctorChecks?: (
    state: StateHandle,
    status: { readonly projects: ReadonlyArray<{ readonly name: string }> },
    next: NextCommand,
  ) => Effect.Effect<ReadonlyArray<SlotDoctorCheck<Id>>, HostError, R>;
};

/** One slot's name. */
export type SlotName = Exclude<keyof ExtensionSlots, "id">;
