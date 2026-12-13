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
import { withLengthWarnings, withSourceErrors } from "../envelope/source-errors.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { implement } from "./route.ts";

/** Source registration, inspection, relocation and removal. */
export const sourceCommands = [
  implement(sourceList, {
    view: sourceInspectView,
    run: (_, { stateOptions, outcome }) =>
      listSources(stateOptions).pipe(
        Effect.map(({ sources, takenGeneratedNames, nameClashes }) =>
          withSourceErrors(sourcesOutcome(outcome, sources), {
            takenGeneratedNames,
            nameClashes,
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
    // The source at its new folder warns about its text past a limit, as `source add` does.
    run: ({ source, sourcePath }, { stateOptions, outcome }) =>
      Effect.gen(function* () {
        const applied = yield* relocateNamedSource(stateOptions, { source, sourcePath });
        const { sources } = yield* (yield* readInvocationSnapshot(stateOptions)).catalog;
        return withLengthWarnings(
          outcome.applied(applied),
          sources.filter(({ registration }) => registration.id === applied.registration.id),
        );
      }),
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
