import {
  docsAttach,
  docsConfigure,
  docsDetach,
  docsIcons,
  docsList,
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

/** The specs of each extension's commands, in the order each group lists its subcommands. */
export const extensionSpecs = {
  docs: [
    docsList,
    docsAttach,
    docsDetach,
    docsSearch,
    docsIcons,
    docsServe,
    docsConfigure,
    docsTarget,
  ],
  scripts: [scriptRun, scriptShow, scriptHistoryList, scriptHistoryShow, scriptHistoryClear, types],
} as const satisfies { readonly [Id in ExtensionId]: ReadonlyArray<AnyCommandSpec> };
