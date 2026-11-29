import { Effect } from "effect";
import { toolIds } from "../../domain/tools/tools.ts";
import { switchedOnTools } from "../../features/tools/switched-on.ts";
import { describeHelp } from "../commands/index.ts";
import { resultOutcome } from "../envelope/outcomes.ts";
import { currentVersionReport } from "../../version.ts";
import type { RoutesFor } from "./route.ts";

/**
 * Help and version discovery, which describe the installed Tack. The root help also reads which
 * tools the state switches on, when there is a state, so its map leaves the others out.
 */
export const discoveryRoutes: RoutesFor<"help" | "version"> = {
  help: {
    needsHome: false,
    stateOptional: true,
    run: (invocation, stateOptions) =>
      describeHelp(invocation.commandPath).pipe(
        Effect.flatMap((help) =>
          invocation.commandPath.length > 0
            ? Effect.succeed(help)
            : switchedOnTools(stateOptions).pipe(
                Effect.map((on) => ({
                  ...help,
                  toolsOff: toolIds.filter((tool) => on.includes(tool) === false),
                })),
              ),
        ),
        Effect.map(resultOutcome),
      ),
  },
  version: {
    needsHome: false,
    stateless: true,
    run: () => Effect.sync(() => resultOutcome(currentVersionReport())),
  },
};
