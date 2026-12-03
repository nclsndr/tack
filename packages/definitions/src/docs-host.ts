import { Context, type Effect } from "effect";
import type { PayloadRefusal } from "./extensions.ts";
import type { DocsProjectSlice } from "./docs-slice.ts";
import type { KindEntry, MountRequests, MountScope, SlotProject, SourceResource } from "./slots.ts";

/**
 * A failure the host raised, such as an unreadable state or an unknown project. An extension
 * passes it on as it is, and the core words it as it words its own.
 */
export type HostError = { readonly _tag: string; readonly message: string };

/** Where one run reads and writes Tack state, as the host knows it; the extension only hands it back. */
export type StateHandle = object;

/** One project as docs reads it: its slot view, and whether it is active or being removed. */
export type DocsProjectView = SlotProject<"docs"> & {
  readonly active: boolean;
  /** The enabled profiles of the project that do not fully resolve, with the command that says why. */
  readonly unresolvedProfiles: ReadonlyArray<{ readonly name: string; readonly check: string }>;
};

/** A docs mount the core recorded: its project, root, resource, destination and source folder. */
export type RecordedMount = {
  readonly projectName: string;
  readonly root: string;
  readonly resource: SourceResource;
  readonly destinationPath: string;
  readonly sourceDirectoryPath: string;
};

/** One healthy docs entry of the catalog, with its source checkout and its reader settings. */
export type DocsEntryView = SourceResource & {
  readonly sourcePath: string;
  readonly directoryPath: string;
  readonly readerConfig: { readonly kind: "source"; readonly path: string };
};

/** What docs reads of the catalog: its docs entries and what keeps others out of it. */
export type DocsCatalogView = {
  readonly entries: ReadonlyArray<DocsEntryView>;
  /** Docs entries a source declares that the catalog set aside, with the reason. */
  readonly quarantined: ReadonlyArray<
    SourceResource & { readonly code: string; readonly message: string }
  >;
  /** The registrations whose source could not be read. */
  readonly unhealthySourceIds: ReadonlyArray<string>;
  /** The sources that have a label, by label. */
  readonly labels: ReadonlyArray<{ readonly label: string; readonly sourceRegistrationId: string }>;
  /** The shortest unambiguous reference to a docs resource: `guide`, or `tools:guide`. */
  reference(this: void, resource: SourceResource): string;
  /** The label that names a source unambiguously, otherwise its registration ID. */
  qualifier(this: void, sourceRegistrationId: string): string;
};

/** How the core would plan one recorded or wanted docs mount now. */
export type MountStatus = {
  readonly resource: SourceResource;
  readonly destinationPath: string;
  readonly action: "create" | "keep" | "remove" | "conflict";
  /** Why a conflicting mount cannot be planned. */
  readonly message?: string;
};

/** The state one docs operation read, with the host's answers about it. */
export type DocsStateReader = {
  readonly projects: ReadonlyArray<DocsProjectView>;
  readonly sources: ReadonlyArray<{ readonly id: string; readonly canonicalPath: string }>;
  /** Every docs mount the core recorded. */
  readonly mounts: ReadonlyArray<RecordedMount>;
  readonly catalog: Effect.Effect<DocsCatalogView, HostError>;
  /** The deepest registered root containing `cwd`, of `projectName` when one is named. */
  containingRoot(
    this: void,
    cwd: string,
    projectName?: string,
  ): Effect.Effect<
    {
      readonly canonicalCwd: string;
      readonly containing?: { readonly projectName: string; readonly root: string };
    },
    HostError
  >;
  /** The core's refusal for a selector that names no active project. */
  projectNotFound(this: void, projectName: string | undefined, canonicalCwd: string): HostError;
  /** Refuses a project whose selection a fixed profile owns. */
  refuseFixed(this: void, projectName: string): Effect.Effect<void, HostError>;
  /** How the core would plan the project's docs mounts now, from the mounts docs requests. */
  mountStatus(
    this: void,
    projectName: string,
    requestsOf: (input: {
      readonly projects: ReadonlyArray<SlotProject<"docs">>;
      readonly entries: ReadonlyArray<KindEntry>;
      readonly scope: MountScope;
    }) => MountRequests,
  ): Effect.Effect<ReadonlyArray<MountStatus>, HostError>;
  /** Fails with the reason when a recorded mount's root or parents can no longer hold it safely. */
  mountParents(this: void, mount: RecordedMount): Effect.Effect<void, { readonly message: string }>;
  /** Whether the recorded mount's destination is the link the core made. */
  mountLinked(this: void, mount: RecordedMount): Effect.Effect<boolean>;
};

/** What the core lets the docs extension read and change. */
export class DocsHost extends Context.Service<
  DocsHost,
  {
    /** Reads the state once. */
    read(this: void, state: StateHandle): Effect.Effect<DocsStateReader, HostError>;
    /**
     * Changes one project's docs slice under the state lock: `change` reads the state and returns
     * the project, its new slice and a value, which the change returns once the state is saved.
     */
    mutate<A, E, R>(
      this: void,
      state: StateHandle,
      change: (
        reader: DocsStateReader,
      ) => Effect.Effect<
        { readonly projectName: string; readonly slice: DocsProjectSlice; readonly value: A },
        E,
        R
      >,
    ): Effect.Effect<A, E | HostError, R>;
    /**
     * Why this run cannot start the extension's payload package; absent when it can. `retry` is
     * the command the message says to run again once the package is installed.
     */
    payloadRefusal(this: void, retry: string): Effect.Effect<PayloadRefusal | undefined, HostError>;
    /** Whether this run may open a browser: an operator at a terminal, not CI or an agent. */
    interactive(this: void): Effect.Effect<boolean>;
    /** The state directory, which holds the reader's cache. */
    stateDirectory(this: void, state: StateHandle): Effect.Effect<string, HostError>;
    /**
     * Takes the lock file at `path` for this process, as the core takes its own locks; fails when
     * another live process holds it.
     */
    lock(
      this: void,
      path: string,
    ): Effect.Effect<{ readonly release: Effect.Effect<void, HostError> }, HostError>;
  }
>()("@tackup/definitions/DocsHost") {}
