import { Effect } from "effect";
import { listSources } from "../../features/imports/import-display.ts";
import { relocateSource } from "../../features/sources/source.ts";
import { removeSource } from "../../features/removal/source-removal.ts";
import { sourceAddOutcome } from "./source-add.ts";
import { appliedAs, removalOutcome, sourcesOutcome } from "../envelope/outcomes.ts";
import type { RoutesFor } from "./route.ts";

/** Source registration. */
export const sourceRoutes: RoutesFor<
  "source-add" | "source-list" | "source-relocate" | "source-remove"
> = {
  "source-add": {
    // Its delivery reaches the user target as well as every project.
    needsHome: true,
    run: (invocation, stateOptions) => sourceAddOutcome(stateOptions, invocation),
  },
  "source-relocate": {
    needsHome: false,
    run: (invocation, stateOptions) =>
      relocateSource(stateOptions, invocation).pipe(Effect.map(appliedAs("source-relocate"))),
  },
  "source-remove": {
    needsHome: false,
    run: (invocation, stateOptions) =>
      removeSource(stateOptions, invocation.source, { apply: invocation.apply }).pipe(
        Effect.map((execution) =>
          removalOutcome(execution, {
            planned: [execution.plan.removal],
            applied: execution.applied === undefined ? undefined : [execution.applied.removal],
          }),
        ),
      ),
  },
  "source-list": {
    needsHome: false,
    run: (_, stateOptions) => listSources(stateOptions).pipe(Effect.map(sourcesOutcome)),
  },
};
