import { adapterDisable, adapterEnable, adapterList } from "./adapter.ts";
import {
  docsAttach,
  docsConfigure,
  docsDetach,
  docsIcons,
  docsList,
  docsSearch,
  docsServe,
  docsTarget,
} from "./docs-specs.ts";
import { extensionDisable, extensionEnable, extensionList } from "./extension.ts";
import {
  scriptHistoryClear,
  scriptHistoryList,
  scriptHistoryShow,
  scriptRun,
  scriptShow,
  types,
} from "./script-specs.ts";

/**
 * The specs of the core commands built with the command builder, in the order each group lists
 * its subcommands. The commands not built with it yet are declared in `declarations.ts`; together
 * they hold every command exactly once.
 */
export const coreSpecs = [
  adapterList,
  adapterEnable,
  adapterDisable,
  extensionList,
  extensionEnable,
  extensionDisable,
  docsList,
  docsAttach,
  docsDetach,
  docsSearch,
  docsIcons,
  docsServe,
  docsConfigure,
  docsTarget,
  scriptRun,
  scriptShow,
  scriptHistoryList,
  scriptHistoryShow,
  scriptHistoryClear,
  types,
] as const;

/** One core spec. */
export type CoreSpec = (typeof coreSpecs)[number];
