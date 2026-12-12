import { Effect } from "effect";
import { listSources } from "../../features/imports/import-display.ts";
import { relocateNamedSource } from "../../features/registration/source-relocate.ts";
import { removeSource } from "../../features/removal/source-removal.ts";
import { sourceAddOutcome } from "./source-add.ts";
import { removalOutcome, sourcesOutcome } from "../envelope/outcomes.ts";
import { sourceAdd, sourceList, sourceRelocate, sourceRemove } from "../commands/sources.ts";
import { sourceAddView, sourceRelocateView } from "../human/mutation-views.ts";
import { sourceInspectView } from "../human/inspection-sources.ts";
import { sourceRemoveView } from "../human/removal-views.ts";
import { withSourceErrors } from "../envelope/source-errors.ts";
import { implement } from "./route.ts";

/** Source registration, inspection, relocation and removal. */
export const sourceCommands = [
  implement(sourceList, {
    view: sourceInspectView,
    run: (_, { stateOptions, outcome }) =>
      listSources(stateOptions).pipe(
        Effect.map(({ sources, takenGeneratedNames, sharedResourceNames }) =>
          withSourceErrors(sourcesOutcome(outcome, sources), {
            takenGeneratedNames,
            sharedResourceNames,
            sources,
          }),
        ),
      ),
  }),
  implement(sourceAdd, {
    // Its delivery reaches the user target as well as every project.
    view: sourceAddView,
    run: (invocation, { stateOptions, outcome }) =>
      sourceAddOutcome(stateOptions, outcome, invocation),
  }),
  implement(sourceRelocate, {
    view: sourceRelocateView,
    run: ({ source, sourcePath }, { stateOptions, outcome }) =>
      relocateNamedSource(stateOptions, { source, sourcePath }).pipe(
        Effect.map((applied) => outcome.applied(applied)),
      ),
  }),
  implement(sourceRemove, {
    view: sourceRemoveView,
    run: (invocation, { stateOptions }) =>
      removeSource(stateOptions, invocation.source, { apply: invocation.apply }).pipe(
        Effect.map((execution) =>
          removalOutcome(execution, {
            planned: [execution.plan.removal],
            applied: execution.applied === undefined ? undefined : [execution.applied.removal],
          }),
        ),
      ),
  }),
] as const;
