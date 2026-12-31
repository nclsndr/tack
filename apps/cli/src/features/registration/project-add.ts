import { Effect, Path } from "effect";
import type { StateOptions } from "../../services/state-store.ts";
import {
  registerProject,
  registeringProject,
  type RegisterProjectOptions,
  type RegisterProjectResult,
} from "../projects/project.ts";
import {
  applySyncPlan,
  planSync,
  type SyncApplication,
  type SyncPlan,
} from "../reconciliation/sync-command.ts";
import { makeCommandSnapshot } from "../snapshot/command-snapshot.ts";
import { refuseTakenGeneratedNames } from "../sources/catalog.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";
import { previewBase, type PlannedInitialization } from "./preview-base.ts";
import { rootSourceWarnings } from "../projects/root-source.ts";
import type { SetupWarning } from "../../domain/hints/setup-warnings.ts";

/**
 * What `project add` did or would do:
 * - `preview`: the registration it would make, or that exists already, the state its `--apply`
 *   would initialize, absent when it creates none, and the sync its `--apply` runs after
 *   registering. `writes` says whether that `--apply` would change anything.
 * - `registered`: the project registered or confirmed, then synced.
 */
export type ProjectAddition =
  | {
      readonly _tag: "preview";
      readonly registration: RegisterProjectResult;
      readonly initialization: PlannedInitialization | undefined;
      readonly delivery: SyncPlan;
      readonly writes: boolean;
      /** A `tack.yaml` at the project's root that no registered source reads. */
      readonly warnings: ReadonlyArray<SetupWarning>;
    }
  | {
      readonly _tag: "registered";
      readonly registration: RegisterProjectResult;
      readonly delivery: { readonly plan: SyncPlan; readonly applied: SyncApplication };
      readonly warnings: ReadonlyArray<SetupWarning>;
    };

/** The sync that delivers one project: its links and docs mounts, as `sync --project` plans them. */
export const deliveryOf = (cwd: string, projectName: string) => ({
  apply: false,
  cwd,
  selector: { _tag: "project", projectName } as const,
});

/** Whether applying a sync plan would change a link, a docs mount, a hook entry or a guidance skill. */
export const changes = (plan: SyncPlan) =>
  (plan.resources?.plan.units ?? []).some((unit) => unit.actions.length > 0) ||
  plan.mounts.some((mount) => mount.actions.length > 0) ||
  plan.settingsEntries.some((file) => file.actions.length > 0) ||
  plan.generatedSkills.some((report) => report.state !== "current") ||
  plan.pendingRemovals.length > 0;

/**
 * Previews registering the Git repository at `repositoryCwd` as a project, and registers it with
 * `apply`, then syncs it, as `project remove` removes its links. The preview stages the registration in the state, or in the empty state its
 * `--apply` would initialize, and plans the project's sync on it; it writes nothing. A project
 * registered already with the same anchor and roots is confirmed, and its sync still runs.
 */
export const addProject = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  request: RegisterProjectOptions & { readonly apply: boolean },
) {
  const cwd = (yield* Path.Path).resolve(".");
  if (request.apply === false) {
    const base = yield* previewBase(stateOptions);
    const staged = yield* registeringProject(request)(base.snapshot.state);
    const delivery = yield* planSync(
      stateOptions,
      deliveryOf(cwd, staged.value.project.name),
      yield* makeCommandSnapshot(staged.state, base.snapshot),
    );
    const preview: ProjectAddition = {
      _tag: "preview",
      registration: staged.value,
      initialization: base.initialization,
      delivery,
      writes: staged.value.alreadyRegistered === false || changes(delivery),
      warnings: yield* rootSourceWarnings(
        [staged.value.project],
        yield* base.snapshot.sourceInspections,
      ),
    };
    return preview;
  }
  // The sync after the registration would refuse a skill named like a generated one: refuse first.
  yield* refuseTakenGeneratedNames(yield* (yield* previewBase(stateOptions)).snapshot.catalog);
  const registration = yield* registerProject(stateOptions, request);
  // Planned again under the writer from the registered state, as `sync --apply` replans.
  const { warnings, ...delivery } = yield* withCommandWriter(stateOptions, (writer, snapshot) =>
    Effect.gen(function* () {
      const plan = yield* planSync(
        stateOptions,
        deliveryOf(cwd, registration.project.name),
        snapshot,
      );
      return {
        plan,
        applied: yield* applySyncPlan(writer, plan),
        warnings: yield* rootSourceWarnings(
          [registration.project],
          yield* snapshot.sourceInspections,
        ),
      };
    }),
  );
  const registered: ProjectAddition = { _tag: "registered", registration, delivery, warnings };
  return registered;
});
