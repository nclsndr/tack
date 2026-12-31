import { Effect, Schema } from "effect";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { partialCauseDiagnostic } from "../envelope/partial-causes.ts";
import {
  refreshLayerCauses,
  runProjectRefreshCommand,
} from "../../features/refresh/project-refresh.ts";
import { removeProject } from "../../features/removal/project-removal.ts";
import { addProject, type ProjectAddition } from "../../features/registration/project-add.ts";
import { ProjectRegistrationPlanSchema } from "../../features/projects/project.ts";
import {
  projectsOutcome,
  removalOutcome,
  syncApplicationPayload,
  syncPlanPayload,
  syncWarnings,
  toJson,
  withSetupWarnings,
} from "../envelope/outcomes.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import type { OutcomeBuilders } from "@tackup/definitions";
import { initializationNotice } from "./source-add.ts";
import { afterSync } from "./sync.ts";
import {
  type ProjectRenameExecution,
  renameProject,
} from "../../features/registration/project-rename.ts";
import {
  projectAdd,
  projectHooksDisable,
  projectHooksEnable,
  projectHooksList,
  projectList,
  projectRefresh,
  projectRemove,
  projectRename,
} from "../commands/projects.ts";
import {
  projectAddView,
  projectHooksChangeView,
  projectRenameView,
} from "../human/mutation-views.ts";
import { listProjectHooks, setProjectHooks } from "../../features/choices/project-hooks.ts";
import { withCommandWriter } from "../../features/writer/recovered-writer.ts";
import { projectHooksListView, projectInspectView } from "../human/inspection-sources.ts";
import { projectRefreshView, projectRemoveView } from "../human/removal-views.ts";
import { cwdOrCurrent, implement } from "./route.ts";

const encodeRegistrationPlan = Schema.encodeSync(ProjectRegistrationPlanSchema);

/**
 * The classification and diagnostics of a command that syncs one project after changing it, as
 * `project add` and `project rename` do: the sync's warnings, as `sync --project` reports them,
 * then `notices`; partial when that sync meets something in the way.
 */
const syncedProjectNotes = (
  delivery: Parameters<typeof syncWarnings>[0],
  notices: ReturnType<typeof initializationNotice> = [],
) => {
  const warnings = syncWarnings(delivery).map((warning) => ({
    ...warning,
    severity: "warning" as const,
  }));
  return {
    classification: warnings.length === 0 ? ("success" as const) : ("partial" as const),
    diagnostics: [...warnings, ...notices],
  };
};

/**
 * Presents what `project add` previewed or applied: the registration and the sync of the project,
 * partial when that sync meets something in the way. A preview that would change anything names its
 * `--apply`, with the repository it was given, and the state that `--apply` would initialize.
 */
const projectAddOutcome = (
  outcome: OutcomeBuilders<typeof projectAdd.payloads, PublicOutcome>,
  addition: ProjectAddition,
  invocation: { readonly name: string; readonly repositoryCwd?: string },
): PublicOutcome => {
  if (addition._tag === "preview") {
    return {
      ...syncedProjectNotes(
        { plan: addition.delivery },
        initializationNotice(addition.initialization),
      ),
      next:
        addition.writes === false
          ? []
          : [
              [
                "tack",
                "project",
                "add",
                invocation.name,
                ...(invocation.repositoryCwd === undefined
                  ? []
                  : ["--repository-cwd", invocation.repositoryCwd]),
                "--apply",
              ],
            ],
      plan: toJson(
        encodeRegistrationPlan({
          kind: "project-registration-plan",
          ...addition.registration,
          delivery: syncPlanPayload(addition.delivery, undefined),
        }),
      ),
    };
  }
  const { plan, applied } = addition.delivery;
  return {
    ...outcome.applied({
      ...addition.registration,
      delivery: syncPlanPayload(plan, undefined),
      delivered: syncApplicationPayload(plan, applied),
    }),
    ...syncedProjectNotes(addition.delivery),
  };
};

/**
 * Presents what `project rename` previewed or applied: the rename and the sync of the project under
 * its new name, partial when that sync meets something in the way. A preview that would change
 * anything names its `--apply`.
 */
const projectRenameOutcome = (
  outcome: OutcomeBuilders<typeof projectRename.payloads, PublicOutcome>,
  execution: ProjectRenameExecution,
  invocation: { readonly name: string; readonly newName: string },
): PublicOutcome => {
  if (execution._tag === "preview") {
    return {
      ...outcome.plan({
        ...execution.renaming,
        delivery: syncPlanPayload(execution.delivery, undefined),
      }),
      ...syncedProjectNotes({ plan: execution.delivery }),
      next: execution.writes
        ? [["tack", "project", "rename", invocation.name, invocation.newName, "--apply"]]
        : [],
    };
  }
  const { plan, applied } = execution.delivery;
  return {
    ...outcome.applied({
      ...execution.renaming,
      delivery: syncPlanPayload(plan, undefined),
      delivered: syncApplicationPayload(plan, applied),
    }),
    ...syncedProjectNotes(execution.delivery),
  };
};

/** Project registration, inspection, renaming, refresh and removal. */
export const projectCommands = [
  implement(projectList, {
    view: projectInspectView,
    run: (_, { stateOptions, outcome }) =>
      readInvocationSnapshot(stateOptions).pipe(
        Effect.flatMap((snapshot) => snapshot.projectInspections),
        Effect.map((projects) => projectsOutcome(outcome, projects)),
      ),
  }),
  implement(projectAdd, {
    view: projectAddView,
    run: (invocation, { stateOptions, outcome }) =>
      Effect.gen(function* () {
        const repositoryCwd = yield* cwdOrCurrent(invocation.repositoryCwd);
        const addition = yield* addProject(stateOptions, {
          name: invocation.name,
          repositoryCwd,
          apply: invocation.apply,
        });
        yield* afterSync(stateOptions, addition._tag === "registered");
        const delivery = addition._tag === "preview" ? addition.delivery : addition.delivery.plan;
        // The project's sync reports what `sync --project` would; the root-source warning is add's own.
        return withSetupWarnings(projectAddOutcome(outcome, addition, invocation), [
          ...addition.warnings,
          ...(delivery.resources?.warnings ?? []),
        ]);
      }),
  }),
  implement(projectHooksList, {
    view: projectHooksListView,
    run: (invocation, { stateOptions, outcome }) =>
      readInvocationSnapshot(stateOptions).pipe(
        Effect.flatMap(({ state }) =>
          listProjectHooks(state, invocation.projectName, stateOptions.homeDirectory),
        ),
        Effect.map((settings) => outcome.result({ settings })),
      ),
  }),
  implement(projectHooksEnable, {
    view: projectHooksChangeView,
    run: (invocation, { stateOptions, outcome }) =>
      withCommandWriter(stateOptions, (writer) =>
        setProjectHooks(writer, invocation, {
          enabled: true,
          home: stateOptions.homeDirectory,
        }).pipe(Effect.map(outcome.applied)),
      ),
  }),
  implement(projectHooksDisable, {
    view: projectHooksChangeView,
    run: (invocation, { stateOptions, outcome }) =>
      withCommandWriter(stateOptions, (writer) =>
        setProjectHooks(writer, invocation, {
          enabled: false,
          home: stateOptions.homeDirectory,
        }).pipe(Effect.map(outcome.applied)),
      ),
  }),
  implement(projectRename, {
    view: projectRenameView,
    run: (invocation, { stateOptions, outcome }) =>
      Effect.gen(function* () {
        const execution = yield* renameProject(stateOptions, invocation);
        yield* afterSync(stateOptions, execution._tag === "renamed");
        return projectRenameOutcome(outcome, execution, invocation);
      }),
  }),
  implement(projectRefresh, {
    view: projectRefreshView,
    run: (invocation, { stateOptions }) =>
      runProjectRefreshCommand(stateOptions, {
        apply: invocation.apply,
        ...(invocation.cwd === undefined ? {} : { cwd: invocation.cwd }),
        selector: invocation.selector,
      }).pipe(
        Effect.flatMap((execution) =>
          Effect.map(refreshLayerCauses(stateOptions, execution.plan), (layerCauses) =>
            removalOutcome(
              execution,
              { planned: execution.plan.removals, applied: execution.applied?.removals },
              [
                ...layerCauses.map(partialCauseDiagnostic),
                ...((execution.applied ?? execution.plan).mounts.some(
                  (mounts) => mounts.complete === false,
                )
                  ? [
                      {
                        code: "project-refresh-docs-partial",
                        message:
                          "Docs sync retains conflicts or unavailable resources. Run sync --no-adapters to inspect and repair.",
                      },
                    ]
                  : []),
              ],
            ),
          ),
        ),
      ),
  }),
  implement(projectRemove, {
    view: projectRemoveView,
    run: (invocation, { stateOptions }) =>
      removeProject(stateOptions, invocation.name, { apply: invocation.apply }).pipe(
        Effect.map((execution) =>
          removalOutcome(execution, {
            planned: [execution.plan.removal],
            applied: execution.applied === undefined ? undefined : [execution.applied.removal],
          }),
        ),
      ),
  }),
] as const;
