import type { ExtensionId, ProjectSlicesSchema } from "./extensions.ts";

/** The part of one project record an extension owns, as its slice schema decodes it. */
type ProjectSliceOf<Id extends ExtensionId> = (typeof ProjectSlicesSchema.Type)[Id];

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
