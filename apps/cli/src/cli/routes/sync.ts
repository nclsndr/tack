import { syncFlagEntries, type SyncFlags } from "@tackup/definitions";
import { Effect } from "effect";
import { harnessLinkFolders } from "../../domain/adapters/adapter-layout.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { Installation } from "../../services/installation.ts";
import type { SyncOptions } from "../../domain/reconciliation/sync-schema.ts";
import type { ReconcilePlanningRequest } from "../commands/model.ts";
import { runSyncCommand } from "../../features/reconciliation/sync-command.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { readExtensionNeeds } from "../../features/extensions/extensions.ts";
import { syncOutcome, withExtensionNeeds } from "../envelope/outcomes.ts";
import { withGuidanceWarnings, withSourceErrors } from "../envelope/source-errors.ts";
import { sync as syncSpec } from "../commands/sync.ts";
import { renderSync } from "../human/sync.ts";
import { cwdOrCurrent, implement } from "./route.ts";

/** The flags of extensions a sync request gives. */
const givenFlags = (request: SyncFlags): Pick<SyncOptions, keyof SyncFlags> =>
  Object.fromEntries(
    syncFlagEntries.flatMap(([key]) => (request[key] === true ? [[key, true]] : [])),
  );

/** The narrowing flags a sync request carries, or none when it gave no such flag. */
const syncOptionsOf = (request: ReconcilePlanningRequest) => {
  const adapters = request.adapterOverride ?? [];
  const options = {
    ...(adapters.length === 0 ? {} : { adapters }),
    ...givenFlags(request),
    ...(request.source === undefined ? {} : { source: request.source }),
    ...(request.force === true ? { force: true as const } : {}),
  } satisfies SyncOptions;
  return Object.keys(options).length === 0 ? undefined : options;
};

// Coverage skip: only a run that keeps built-ins copies, as the package gate's does, prunes them.
/* v8 ignore start -- @preserve */
/**
 * After a run that keeps built-ins copies applies a sync, removes the copies that neither this
 * version nor a link of this state needs. It is best effort and never changes the sync's outcome.
 */
const pruneUnlinkedBuiltIns = (
  stateOptions: StateOptions,
  prune: (folders: ReadonlyArray<string>) => Effect.Effect<void>,
) =>
  readInvocationSnapshot(stateOptions).pipe(
    Effect.flatMap(({ state }) => {
      const home = stateOptions.homeDirectory;
      return home === undefined
        ? Effect.void
        : prune(
            harnessLinkFolders([
              { _tag: "user", canonicalPath: home },
              ...state.data.projects.flatMap((project) =>
                project.roots.map((path) => ({
                  _tag: "project-root" as const,
                  canonicalPath: path,
                })),
              ),
            ]),
          );
    }),
    Effect.ignore,
  );
/** After an applied sync in a run that keeps built-ins copies, prunes the ones nothing needs. */
export const afterSync = (stateOptions: StateOptions, applied: boolean) =>
  Installation.use((installation) =>
    applied === true && installation.pruneBuiltIns !== undefined
      ? pruneUnlinkedBuiltIns(stateOptions, installation.pruneBuiltIns)
      : Effect.void,
  );
/* v8 ignore stop -- @preserve */

const sync = (stateOptions: StateOptions, request: ReconcilePlanningRequest, apply: boolean) =>
  Effect.gen(function* () {
    const outcome = yield* syncOf(stateOptions, request, apply);
    // A sync changes no switch and no source, so the snapshot it leaves serves the needs, and the
    // label clashes it reports as the read-only commands do: an error that makes it partial. Two
    // sources that share a resource name are the collision its plan reports, when it has one.
    const { takenGeneratedNames, sources } = yield* (yield* readInvocationSnapshot(stateOptions))
      .catalog;
    return withSourceErrors(
      withGuidanceWarnings(
        withExtensionNeeds(outcome, yield* readExtensionNeeds(stateOptions)),
        sources ?? [],
      ),
      { takenGeneratedNames, sources },
    );
  });

const syncOf = (stateOptions: StateOptions, request: ReconcilePlanningRequest, apply: boolean) =>
  cwdOrCurrent(request.cwd).pipe(
    Effect.flatMap((cwd) =>
      runSyncCommand(stateOptions, {
        ...(request.adapterOverride === undefined
          ? {}
          : { adapterOverride: request.adapterOverride }),
        apply,
        cwd,
        ...givenFlags(request),
        selector: request.selector,
        ...(request.source === undefined ? {} : { source: request.source }),
        ...(request.force === true ? { force: true } : {}),
      }),
    ),
    Effect.tap((execution) => afterSync(stateOptions, execution.applied !== undefined)),
    Effect.map((execution) => syncOutcome(execution, syncOptionsOf(request))),
  );

/** `tack sync`: preview, then apply, the selected links and docs mounts. */
export const syncCommand = implement(syncSpec, {
  view: renderSync,
  run: (invocation, { stateOptions }) => sync(stateOptions, invocation, invocation.apply),
});
