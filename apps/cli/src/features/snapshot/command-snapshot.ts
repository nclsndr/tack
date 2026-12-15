import { Context, Effect, type FileSystem, Option, type Path } from "effect";
import { readState, type StateOptions } from "../../services/state-store.ts";
import { type State } from "../../domain/state/state-schema.ts";
import { resolveCatalog, withUnusedBundleSources } from "../sources/catalog.ts";
import type { ResolvedCatalog } from "../../domain/sources/catalog-schema.ts";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { allProfileLayers } from "../../domain/state/state-intent.ts";
import { unusedBundleSources } from "../../domain/state/bundle-use.ts";
import { resolveProfileLayers } from "../sources/profile-layers.ts";
import { inspectSources, withUnusedBundles } from "../sources/source.ts";
import { inspectProjects } from "../projects/project.ts";

type SourceInspections = ReturnType<typeof inspectSources>;

/** The layers of a state, read once from the inspections and the catalog of its snapshot. */
const cachedLayers = (
  state: State,
  { sourceInspections, catalog }: Pick<CommandSnapshot, "sourceInspections" | "catalog">,
) =>
  Effect.cached(
    Effect.gen(function* () {
      // A state without layers reads nothing for them, not even the catalog.
      if (allProfileLayers(state).length === 0) return [];
      return yield* resolveProfileLayers(state, yield* sourceInspections, yield* catalog);
    }),
  );

/**
 * One state document as a command decoded it, with what is derived from it. Each derived value is
 * computed on first use and shared afterwards, so a command resolves the catalog at most once for
 * the document it observes. A snapshot lives for one invocation and is never written.
 */
export type CommandSnapshot = {
  readonly state: State;
  /** Every registered and built-in source, inspected once. */
  readonly sourceInspections: Effect.Effect<
    Effect.Success<SourceInspections>,
    Effect.Error<SourceInspections>,
    Effect.Services<SourceInspections>
  >;
  /** The resolved catalog, built once from `sourceInspections`. */
  readonly catalog: Effect.Effect<
    ResolvedCatalog,
    Effect.Error<SourceInspections>,
    Effect.Services<SourceInspections> | FileSystem.FileSystem | Path.Path
  >;
  /** The enabled profile layers as their sources declare them now, read once. */
  readonly profileLayers: Effect.Effect<
    ReadonlyArray<ResolvedProfileLayer>,
    Effect.Error<SourceInspections>,
    Effect.Services<SourceInspections> | FileSystem.FileSystem | Path.Path
  >;
  /** The registered projects and their roots, inspected once. */
  readonly projectInspections: ReturnType<typeof inspectProjects>;
};

/**
 * Snapshots `state`. The catalog depends on the registered sources and on the enabled extensions,
 * whose built-in sources it holds, so a snapshot of a document with the same ones as `previous`
 * shares its source inspection and catalog instead of resolving them again. When the document uses
 * other bundle revisions, it marks them again, as which hold names changed.
 */
export const makeCommandSnapshot = Effect.fnUntraced(function* (
  state: State,
  previous?: CommandSnapshot,
) {
  const projectInspections = yield* Effect.cached(inspectProjects(state));
  if (
    previous !== undefined &&
    previous.state.data.sources === state.data.sources &&
    previous.state.data.enabledExtensions === state.data.enabledExtensions
  ) {
    const unused = unusedBundleSources(state);
    if (unusedBundleSources(previous.state).join("\0") === unused.join("\0"))
      return {
        state,
        sourceInspections: previous.sourceInspections,
        catalog: previous.catalog,
        profileLayers: yield* cachedLayers(state, previous),
        projectInspections,
      } satisfies CommandSnapshot;
    // Another bundle revision is in use: the same sources, marked again, hold other names.
    const sourceInspections = yield* Effect.cached(
      Effect.map(previous.sourceInspections, (inspections) =>
        withUnusedBundles(inspections, unused),
      ),
    );
    const catalog = yield* Effect.cached(
      Effect.map(previous.catalog, (resolved) => withUnusedBundleSources(resolved, unused)),
    );
    return {
      state,
      sourceInspections,
      catalog,
      profileLayers: yield* cachedLayers(state, { sourceInspections, catalog }),
      projectInspections,
    } satisfies CommandSnapshot;
  }
  const sourceInspections = yield* Effect.cached(inspectSources(state));
  const catalog = yield* Effect.cached(sourceInspections.pipe(Effect.flatMap(resolveCatalog)));
  return {
    state,
    sourceInspections,
    catalog,
    profileLayers: yield* cachedLayers(state, { sourceInspections, catalog }),
    projectInspections,
  } satisfies CommandSnapshot;
});

/**
 * Snapshots a state document that is not written, with its sources already inspected, such as the
 * state a preview stages: a source registration whose `tack.yaml` may not exist on disk yet.
 */
export const stagedCommandSnapshot = Effect.fnUntraced(function* (
  state: State,
  inspections: Effect.Success<SourceInspections>,
) {
  const sourceInspections = Effect.succeed(inspections);
  const catalog = yield* Effect.cached(resolveCatalog(inspections));
  return {
    state,
    sourceInspections,
    catalog,
    profileLayers: yield* cachedLayers(state, { sourceInspections, catalog }),
    projectInspections: yield* Effect.cached(inspectProjects(state)),
  } satisfies CommandSnapshot;
});

/**
 * Holds the running invocation's snapshot so a command and the host's rendering share one decoded
 * document and one catalog. A write to the state document makes the held snapshot stale; a stale
 * snapshot is never returned as current, only offered for its catalog when the sources still match.
 */
export type SnapshotCell = {
  /** The held snapshot, unless a write has outdated it. */
  readonly fresh: () => CommandSnapshot | undefined;
  /** The last held snapshot, current or not. */
  readonly last: () => CommandSnapshot | undefined;
  readonly hold: (snapshot: CommandSnapshot) => void;
  /** Marks the held snapshot as outdated by a write. */
  readonly invalidate: () => void;
};

/** Builds the empty snapshot cell of one invocation. */
export const makeSnapshotCell = (): SnapshotCell => {
  let held: CommandSnapshot | undefined;
  let stale = false;
  return {
    fresh: () => (stale ? undefined : held),
    last: () => held,
    hold: (snapshot) => {
      held = snapshot;
      stale = false;
    },
    invalidate: () => {
      stale = true;
    },
  };
};

/**
 * The cell of the running invocation, provided by the host. Code that runs without a host, such as
 * a unit test, finds none and works from a fresh snapshot each time.
 */
export class InvocationSnapshot extends Context.Service<InvocationSnapshot, SnapshotCell>()(
  "tack/cli/features/snapshot/command-snapshot/InvocationSnapshot",
) {}

/**
 * The invocation's snapshot of the state document, read without the writer lock on first use.
 * Later calls in the same invocation share it until a write outdates it.
 */
export const readInvocationSnapshot = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const cell = yield* Effect.serviceOption(InvocationSnapshot);
  const existing = Option.isNone(cell) ? undefined : cell.value.fresh();
  if (existing !== undefined) return existing;
  const snapshot = yield* makeCommandSnapshot(
    yield* readState(stateOptions),
    Option.isNone(cell) ? undefined : cell.value.last(),
  );
  if (Option.isSome(cell)) cell.value.hold(snapshot);
  return snapshot;
});

/**
 * Snapshots the document a writer session holds, sharing the catalog with the invocation's last
 * snapshot when neither the registered sources nor the enabled extensions changed.
 */
export const writerInvocationSnapshot = Effect.fnUntraced(function* (state: State) {
  const cell = yield* Effect.serviceOption(InvocationSnapshot);
  const snapshot = yield* makeCommandSnapshot(
    state,
    Option.isNone(cell) ? undefined : cell.value.last(),
  );
  if (Option.isSome(cell)) cell.value.hold(snapshot);
  return snapshot;
});

/**
 * Drops what the invocation holds, for a session that outlives one command: another command can
 * change the state, and an edited file can change what its sources declare, with no write here.
 */
export const forgetInvocationSnapshot = Effect.gen(function* () {
  const cell = yield* Effect.serviceOption(InvocationSnapshot);
  if (Option.isSome(cell)) cell.value.invalidate();
});

/** The catalog of the invocation's snapshot, resolved at most once per document. */
export const resolveInvocationCatalog = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  return yield* (yield* readInvocationSnapshot(stateOptions)).catalog;
});
