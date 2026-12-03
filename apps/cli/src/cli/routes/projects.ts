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
} from "../envelope/outcomes.ts";
import type { PublicOutcome } from "../envelope/public-outcome.ts";
import type { OutcomeBuilders } from "@tackup/definitions";
import { initializationNotice } from "./source-add.ts";
import { afterSync } from "./sync.ts";
import { projectAdd, projectList, projectRefresh, projectRemove } from "../commands/projects.ts";
import { projectAddView } from "../human/mutation-views.ts";
import { projectInspectView } from "../human/inspection-sources.ts";
import { projectRefreshView, projectRemoveView } from "../human/removal-views.ts";
import { cwdOrCurrent, implement } from "./route.ts";

const encodeRegistrationPlan = Schema.encodeSync(ProjectRegistrationPlanSchema);

/** The warnings of a project's sync, as `sync --project` reports them. */
const warningsOf = (warnings: ReturnType<typeof syncWarnings>) =>
  warnings.map((warning) => ({ ...warning, severity: "warning" as const }));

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
    const warnings = warningsOf(syncWarnings({ plan: addition.delivery }));
    return {
      classification: warnings.length === 0 ? "success" : "partial",
      diagnostics: [...warnings, ...initializationNotice(addition.initialization)],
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
  const warnings = warningsOf(syncWarnings(addition.delivery));
  return {
    ...outcome.applied({
      ...addition.registration,
      delivery: syncPlanPayload(plan, undefined),
      delivered: syncApplicationPayload(plan, applied),
    }),
    classification: warnings.length === 0 ? "success" : "partial",
    diagnostics: warnings,
  };
};

/** Project registration, inspection, refresh and removal. */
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
        return projectAddOutcome(outcome, addition, invocation);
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
