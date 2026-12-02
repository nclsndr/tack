import { adapterDisable, adapterEnable, adapterList } from "./adapter.ts";
import { extensionSpecs, type Owner } from "@tackup/definitions";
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

/**
 * The specs of every command, each exactly once, in the order each group lists its subcommands.
 */
export const coreSpecs = [
  adapterList,
  adapterEnable,
  adapterDisable,
  extensionList,
  extensionEnable,
  extensionDisable,
  ...extensionSpecs.docs,
  ...extensionSpecs.scripts,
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

const owners: ReadonlyMap<string, Owner> = new Map(coreSpecs.map(({ tag, owner }) => [tag, owner]));

/** Who owns the command of a tag; a request a root flag selects is the core's. */
export const commandOwnerOf = (tag: string): Owner => owners.get(tag) ?? "core";
