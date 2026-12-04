import type { AnyCommandSpec } from "../command/spec.ts";
import {
  docsAttach,
  docsConfigure,
  docsDetach,
  docsIcons,
  docsList,
  docsReviewWait,
  docsSearch,
  docsServe,
  docsTarget,
} from "../docs/commands.ts";
import type { ExtensionId } from "./ids.ts";
import {
  scriptHistoryClear,
  scriptHistoryList,
  scriptHistoryShow,
  scriptRun,
  scriptShow,
  scriptTypes,
} from "../scripts/commands.ts";

/** The specs of each extension's commands, in the order help lists their rows. */
export const extensionSpecs = {
  docs: [
    docsList,
    docsAttach,
    docsDetach,
    docsConfigure,
    docsSearch,
    docsIcons,
    docsTarget,
    docsServe,
    docsReviewWait,
  ],
  scripts: [
    scriptRun,
    scriptShow,
    scriptTypes,
    scriptHistoryList,
    scriptHistoryShow,
    scriptHistoryClear,
  ],
} as const satisfies { readonly [Id in ExtensionId]: ReadonlyArray<AnyCommandSpec> };
