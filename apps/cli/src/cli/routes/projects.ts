import { Effect } from "effect";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { registerProject } from "../../features/projects/project.ts";
import { runProjectRefreshCommand } from "../../features/refresh/project-refresh.ts";
import { removeProject } from "../../features/removal/project-removal.ts";
import { appliedAs, projectsOutcome, removalOutcome } from "../envelope/outcomes.ts";
import { projectAdd, projectList, projectRefresh, projectRemove } from "../commands/projects.ts";
import { projectAddView } from "../human/mutation-views.ts";
import { projectInspectView } from "../human/inspection-sources.ts";
import { projectRefreshView, projectRemoveView } from "../human/removal-views.ts";
import { cwdOrCurrent, implement } from "./route.ts";

/** Project registration, inspection, refresh and removal. */
export const projectCommands = [
  implement(projectList, {
    view: projectInspectView,
    run: (_, { stateOptions }) =>
      readInvocationSnapshot(stateOptions).pipe(
        Effect.flatMap((snapshot) => snapshot.projectInspections),
        Effect.map(projectsOutcome),
      ),
  }),
  implement(projectAdd, {
    view: projectAddView,
    run: (invocation, { stateOptions }) =>
      cwdOrCurrent(invocation.repositoryCwd).pipe(
        Effect.flatMap((repositoryCwd) =>
          registerProject(stateOptions, { name: invocation.name, repositoryCwd }),
        ),
        Effect.map(appliedAs("project-add")),
      ),
  }),
  implement(projectRefresh, {
    view: projectRefreshView,
    run: (invocation, { stateOptions }) =>
      runProjectRefreshCommand(stateOptions, {
        apply: invocation.apply,
        ...(invocation.cwd === undefined ? {} : { cwd: invocation.cwd }),
        selector: invocation.selector,
      }).pipe(
        Effect.map((execution) =>
          removalOutcome(
            execution,
            { planned: execution.plan.removals, applied: execution.applied?.removals },
            (execution.applied ?? execution.plan).mounts.some((mounts) => mounts.complete === false)
              ? [
                  {
                    code: "project-refresh-docs-partial",
                    message:
                      "Docs sync retains conflicts or unavailable resources. Run sync --no-adapters to inspect and repair.",
                  },
                ]
              : [],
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
