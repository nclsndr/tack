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
} from "./docs-commands.ts";
import type { ExtensionId } from "./extensions.ts";
import type { AnyCommandSpec } from "./command.ts";
import {
  scriptHistoryClear,
  scriptHistoryList,
  scriptHistoryShow,
  scriptRun,
  scriptShow,
  types,
} from "./scripts-commands.ts";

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
  scripts: [scriptRun, scriptShow, types, scriptHistoryList, scriptHistoryShow, scriptHistoryClear],
} as const satisfies { readonly [Id in ExtensionId]: ReadonlyArray<AnyCommandSpec> };
