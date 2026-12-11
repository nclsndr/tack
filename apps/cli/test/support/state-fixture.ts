import { type DocsProject, compareCodeUnits } from "@tackup/definitions";
import { expect } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import type { State } from "../../src/domain/state/state-schema.ts";
import { stateFormat } from "../../src/domain/state/state-format.ts";
import { StateBusyError, type StateOptions } from "../../src/services/state-store.ts";
import { encodeState } from "../../src/domain/state/state-codec.ts";
import { initializeState, mutateState } from "../../src/services/state-store.ts";
import type { JournalEntry, StateProject } from "../../src/domain/state/state-schema.ts";
import type { ReconciliationAction } from "../../src/domain/reconciliation/reconciliation-schema.ts";
import type { Choice } from "../../src/domain/choices/choice-schema.ts";
import { mountLink, type MountLink } from "../../src/domain/links/mount-schema.ts";
import { projectRecordView } from "../../src/domain/projects/project-schema.ts";
import {
  harnessLink,
  linkEvidenceEqual,
  managedLinksOf,
  pendingRemovalsOf,
  type LinkRecord,
} from "../../src/domain/links/link-record-schema.ts";
import type {
  ManagedLinkEvidence,
  ManagedLinkTarget,
} from "../../src/domain/links/managed-link-schema.ts";
import type { AdapterId } from "../../src/domain/adapters/adapter-schema.ts";
import { managedLinkDestinationPath } from "../../src/domain/adapters/adapter-layout.ts";
import type { PendingRemoval } from "../../src/domain/links/pending-removal-schema.ts";

/** Orders records the way a state file lists them: by destination. */
const canonicalLinkOrder = (records: ReadonlyArray<LinkRecord>): LinkRecord[] =>
  [...records].sort((left, right) => compareCodeUnits(left.destinationPath, right.destinationPath));

type FixtureProject = Omit<StateProject, "removingRoots"> & {
  readonly removingRoots?: ReadonlyArray<string>;
};

/** The journal entry a fixture authored in the shape of the one prepared harness action. */
type PreparedHarnessAction =
  | { readonly action: ReconciliationAction }
  | {
      readonly action:
        | {
            readonly _tag: "link-create";
            readonly evidence: ManagedLinkEvidence;
            readonly previousEvidence?: ManagedLinkEvidence;
          }
        | { readonly _tag: "link-remove"; readonly evidence: ManagedLinkEvidence };
    };

/** The data of a flat fixture: runtime collections, optional, plus the parallel lists and flat intent. */
export type FixtureData = Partial<Omit<State["data"], "projects" | "journal">> & {
  readonly projects?: ReadonlyArray<FixtureProject>;
  /** Harness links of the ledger, with nothing owed unless `pendingRemovals` also names them. */
  readonly harnessLinks?: ReadonlyArray<ManagedLinkEvidence>;
  /** Owed removals, which merge into the link record of the same destination. */
  readonly pendingRemovals?: ReadonlyArray<PendingRemoval>;
  /** Docs mounts, recorded in the same ledger as harness links. */
  readonly docsLinks?: ReadonlyArray<MountLink>;
  readonly choices?: ReadonlyArray<Choice>;
  readonly docsProjects?: ReadonlyArray<DocsProject>;
  /** A harness action prepared in the journal. */
  readonly preparedHarnessAction?: PreparedHarnessAction;
  /** A docs mount action prepared in the journal. */
  readonly preparedDocsAction?: {
    readonly action: "create" | "remove";
    readonly evidence: MountLink;
  };
  readonly journal?: ReadonlyArray<JournalEntry>;
};

/** A state written the way tests wrote it before link records: parallel lists and flat intent. */
export type FlatFixture = {
  /** Ignored: kept so fixtures authored with an envelope version still read. */
  readonly version?: number;
  readonly format?: State["format"];
  readonly data: FixtureData;
};

/** Merges parallel managed and pending lists into one link record per destination. */
const linkRecordsFrom = (
  managed: ReadonlyArray<ManagedLinkEvidence>,
  pending: ReadonlyArray<PendingRemoval>,
): LinkRecord[] => {
  const records: LinkRecord[] = managed.map((evidence) => harnessLink(evidence));
  for (const item of pending) {
    const { evidence, ...removal } = item;
    const link = harnessLink(evidence);
    const index = records.findIndex((record) => linkEvidenceEqual(record, link));
    const existing = records[index];
    if (existing === undefined) records.push({ ...link, removal, pendingOnly: true });
    else records[index] = { ...existing, removal };
  }
  return canonicalLinkOrder(records);
};

const journalFrom = (fixture: FixtureData): ReadonlyArray<JournalEntry> | undefined => {
  const entries: JournalEntry[] = [...(fixture.journal ?? [])];
  const action = fixture.preparedHarnessAction?.action;
  if (action?._tag === "link-create")
    entries.push(
      action.previousEvidence === undefined
        ? { _tag: "create", link: harnessLink(action.evidence) }
        : {
            _tag: "replace",
            link: harnessLink(action.evidence),
            previous: harnessLink(action.previousEvidence),
          },
    );
  if (action?._tag === "link-remove")
    entries.push({ _tag: "remove", link: harnessLink(action.evidence) });
  if (fixture.preparedDocsAction !== undefined)
    entries.push({
      _tag: fixture.preparedDocsAction.action,
      link: mountLink(fixture.preparedDocsAction.evidence),
    });
  return entries.length === 0 ? undefined : entries;
};

/** Carries a fixture authored with flat lists into the runtime model: complete, nested and merged. */
export const runtimeFixture = (fixture: FlatFixture): State => {
  const {
    choices,
    preparedDocsAction: _preparedDocsAction,
    docsLinks,
    docsProjects,
    journal: _journal,
    links,
    harnessLinks,
    pendingRemovals,
    projects: authoredProjects,
    preparedHarnessAction: _preparedHarnessAction,
    ...data
  } = fixture.data;
  const projects = (authoredProjects ?? []).map((project) => {
    const projectChoices = (choices ?? []).filter(
      (choice) =>
        choice.namespace._tag === "project" && choice.namespace.projectName === project.name,
    );
    const settings = docsProjects?.find((entry) => entry.projectName === project.name);
    return {
      ...project,
      removingRoots: project.removingRoots ?? [],
      ...(projectChoices.length === 0
        ? {}
        : { choices: projectChoices.map(({ address, decision }) => ({ address, decision })) }),
      ...(settings === undefined
        ? {}
        : {
            extensions: {
              ...project.extensions,
              docs: {
                attachments: settings.attachments.map((resource) => ({
                  ...resource,
                  ...(settings.defaultWritingResource !== undefined &&
                  resource.sourceRegistrationId ===
                    settings.defaultWritingResource.sourceRegistrationId &&
                  resource.name === settings.defaultWritingResource.name
                    ? { writingDefault: true as const }
                    : {}),
                })),
                ...(settings.destination === undefined
                  ? {}
                  : { destination: settings.destination }),
              },
            },
          }),
    };
  });
  const userChoices = (choices ?? [])
    .filter((choice) => choice.namespace._tag === "user")
    .map(({ address, decision }) => ({ address, decision }));
  const journal = journalFrom(fixture.data);
  // Parallel harness-link lists replace the harness-link records only: docs mounts in `links` stay.
  const harnessLinkRecords =
    harnessLinks === undefined && pendingRemovals === undefined
      ? (links ?? [])
      : [
          ...linkRecordsFrom(
            harnessLinks ?? managedLinksOf(links ?? []),
            pendingRemovals ?? pendingRemovalsOf(links ?? []),
          ),
          ...(links ?? []).filter((record) => record.delivery._tag === "mount"),
        ];
  return {
    format: fixture.format ?? stateFormat,
    data: {
      enabledAdapters: [],
      sources: [],
      ...data,
      projects,
      userChoices: data.userChoices ?? userChoices,
      ...(journal === undefined ? {} : { journal }),
      links: canonicalLinkOrder([
        ...harnessLinkRecords,
        ...(docsLinks ?? []).map((evidence) => mountLink(evidence)),
      ]),
    },
  };
};

/**
 * Persists a replacement under the writer lock. The replacement may be authored with flat lists and
 * partial projects, and it is carried into the runtime model before validation.
 */
export const mutateStateFixture = (options: StateOptions, update: (state: State) => FlatFixture) =>
  mutateState(options, (state) => {
    const candidate = runtimeFixture(update(state));
    return Effect.succeed({ state: candidate, value: candidate });
  });

/** Compares historical project registration fields while intent is asserted separately. */
export const projectRecords = (state: State) =>
  state.data.projects.map((project) => projectRecordView(project));

/** Serializes a validated runtime fixture through the production disk codec. */
export const encodeStateFixture = (state: FlatFixture): string =>
  JSON.stringify(Effect.runSync(encodeState(runtimeFixture(state))));

/** The state options of a test: state in `directory`, and the operator home when one is given. */
export function stateOptionsAt(directory: string): { readonly stateDirectory: string };
export function stateOptionsAt(
  directory: string,
  home: string,
): { readonly stateDirectory: string; readonly homeDirectory: string };
export function stateOptionsAt(directory: string, home?: string): StateOptions {
  return home === undefined
    ? { stateDirectory: directory }
    : { stateDirectory: directory, homeDirectory: home };
}

/** The temporary world of a state test: a canonical root with an initialized state below it. */
export type StateFixture = {
  readonly options: StateOptions & {
    readonly stateDirectory: string;
    readonly homeDirectory: string;
  };
  readonly root: string;
  readonly stateDirectory: string;
  readonly statePath: string;
};

/**
 * Runs `use` in a fresh canonical temporary root whose `home` directory exists and whose `state`
 * directory holds an initialized state.
 */
export const withStateFixture = <A, E, R>(use: (fixture: StateFixture) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.realPath(
      yield* fileSystem.makeTempDirectoryScoped({ prefix: "tack-state-" }),
    );
    const stateDirectory = path.join(root, "state");
    const options = {
      stateDirectory,
      homeDirectory: path.join(root, "home"),
    };
    yield* fileSystem.makeDirectory(options.homeDirectory, { recursive: true });
    yield* initializeState(options);
    return yield* use({
      options,
      root,
      stateDirectory,
      statePath: path.join(stateDirectory, "state.json"),
    });
  });

/**
 * Asserts that `run` is refused with `StateBusyError` while another writer holds the state lock in
 * `stateDirectory`, then releases that lock. The store tests own busy and corrupt state; a feature
 * that writes state keeps this one test to show its writes go through the lock, and asserts what
 * `run` left untouched.
 */
export const expectWriterGuarded = <A, E, R>(stateDirectory: string, run: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const lockPath = path.join(stateDirectory, "state.lock");
    yield* fileSystem.writeFileString(lockPath, "busy");
    const error = yield* Effect.flip(run);
    yield* fileSystem.remove(lockPath);
    expect(error).toBeInstanceOf(StateBusyError);
  });

/** The registration id that fixture evidence names for its source. */
export const fixtureSourceId = "00000000-0000-4000-8000-000000000001";

/** A project-root link target. */
export const targetProject = (projectName: string, canonicalPath: string) =>
  ({ _tag: "project-root", canonicalPath, projectName }) satisfies ManagedLinkTarget;

/** A user link target. */
export const targetUser = (canonicalPath: string) =>
  ({ _tag: "user", canonicalPath }) satisfies ManagedLinkTarget;

/** Evidence of one managed link to the resource `name` of the fixture source. */
export const evidenceFor = (
  adapter: AdapterId,
  target: ManagedLinkTarget,
  sourceDirectoryPath: string,
  name: string,
  kind: "agent" | "skill" = "skill",
): ManagedLinkEvidence => ({
  adapter,
  address: { kind, name, sourceRegistrationId: fixtureSourceId },
  sourceDirectoryPath,
  sourceRegistrationId: fixtureSourceId,
  target,
});

/** Creates a relative symbolic link at `destination` to `source`, with its parent directories. */
export const relativeLink = Effect.fnUntraced(function* (destination: string, source: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.makeDirectory(path.dirname(destination), { recursive: true });
  yield* fileSystem.symlink(path.relative(path.dirname(destination), source), destination);
  return destination;
});

/**
 * Lays out the link that `evidence` records: its source (a directory, or an agent file) and a
 * relative link at its derived destination. Returns the destination.
 */
export const setupLink = Effect.fnUntraced(function* (evidence: ManagedLinkEvidence) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (evidence.address.kind === "agent") {
    yield* fileSystem.makeDirectory(path.dirname(evidence.sourceDirectoryPath), {
      recursive: true,
    });
    yield* fileSystem.writeFileString(evidence.sourceDirectoryPath, "# Agent\n");
  } else yield* fileSystem.makeDirectory(evidence.sourceDirectoryPath, { recursive: true });
  return yield* relativeLink(managedLinkDestinationPath(evidence), evidence.sourceDirectoryPath);
});

/** The registration IDs that put a source before, or after, every other source of the state. */
const placedRegistrationIds = {
  first: "00000000-0000-4000-8000-000000000001",
  last: "ffffffff-ffff-4fff-bfff-fffffffffffe",
} as const;

/**
 * Gives the fresh registration `id` the registration ID that puts it first or last in the state's
 * order of sources, which decides the source that keeps a label several sources declare, and
 * returns the new ID. Nothing else in the state may name `id` yet.
 */
export const placeSource = (options: StateOptions, id: string, place: "first" | "last") =>
  mutateStateFixture(options, (state) => ({
    ...state,
    data: {
      ...state.data,
      sources: state.data.sources.map((source) =>
        source.id === id ? { ...source, id: placedRegistrationIds[place] } : source,
      ),
    },
  })).pipe(Effect.as(placedRegistrationIds[place]));
