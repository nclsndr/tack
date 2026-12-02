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
import { catalog } from "./catalog.ts";
import { check } from "./check.ts";
import { doctor } from "./doctor.ts";
import { extensionDisable, extensionEnable, extensionList } from "./extension.ts";
import { guide } from "./guide.ts";
import { importAdd, importList, importRemove } from "./imports.ts";
import { pickExclude, pickInclude, pickList, pickRemove } from "./pick.ts";
import { projectAdd, projectList, projectRefresh, projectRemove } from "./projects.ts";
import { sourceAdd, sourceList, sourceRelocate, sourceRemove } from "./sources.ts";
import { stateClean, stateInit, stateReset } from "./state.ts";
import {
  profileAdopt,
  profileApply,
  profileApplyBundle,
  profileExport,
  profileInspectBundle,
  profileList,
  profileSave,
} from "./profiles.ts";
import { explore } from "./explore.ts";
import { init } from "./init.ts";
import { status } from "./status.ts";
import { sync } from "./sync.ts";
import { upgrade, upgradeStatus } from "./upgrade.ts";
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
  guide,
  check,
  doctor,
  catalog,
  upgrade,
  upgradeStatus,
  status,
  pickList,
  pickInclude,
  pickExclude,
  pickRemove,
  importList,
  importAdd,
  importRemove,
  sourceList,
  sourceAdd,
  sourceRelocate,
  sourceRemove,
  projectList,
  projectAdd,
  projectRefresh,
  projectRemove,
  stateInit,
  stateClean,
  stateReset,
  profileList,
  profileApply,
  profileSave,
  profileAdopt,
  profileExport,
  profileInspectBundle,
  profileApplyBundle,
  explore,
  sync,
  init,
] as const;

/** One core spec. */
export type CoreSpec = (typeof coreSpecs)[number];
