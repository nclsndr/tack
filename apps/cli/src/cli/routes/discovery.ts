import { Effect } from "effect";
import { describeHelp } from "../commands/index.ts";
import { helpRequest, versionRequest } from "../commands/flag-requests.ts";
import { resultOutcome } from "../envelope/outcomes.ts";
import { renderHelp } from "../human/help.ts";
import { renderVersion } from "../human/version.ts";
import { currentVersionReport } from "../../version.ts";
import { implement } from "./route.ts";

/** `--help` and `--version`, which describe the installed Tack without reading state. */
export const flagRequestCommands = [
  implement(helpRequest, {
    stateless: true,
    view: renderHelp,
    run: ({ commandPath }) => describeHelp(commandPath).pipe(Effect.map(resultOutcome)),
  }),
  implement(versionRequest, {
    stateless: true,
    view: renderVersion,
    run: () => Effect.sync(() => resultOutcome(currentVersionReport())),
  }),
] as const;
