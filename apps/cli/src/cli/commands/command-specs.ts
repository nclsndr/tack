import { adapterDisable, adapterEnable, adapterList } from "./adapter.ts";
import { extensionSpecs, type Owner } from "@tackup/definitions";
import { catalog } from "./catalog.ts";
import { bundleApply, bundleExport, bundleInspect } from "./bundles.ts";
import { bundleCheck, profileCheck, sourceCheck } from "./check.ts";
import { doctor } from "./doctor.ts";
import { extensionDisable, extensionEnable, extensionList } from "./extension.ts";
import { guide } from "./guide.ts";
import { importAdd, importCheck, importList, importRemove } from "./imports.ts";
import { pickExclude, pickInclude, pickList, pickRemove } from "./pick.ts";
import {
  projectAdd,
  projectHooksDisable,
  projectHooksEnable,
  projectHooksList,
  projectList,
  projectRefresh,
  projectRemove,
  projectRename,
} from "./projects.ts";
import { sourceAdd, sourceList, sourceRelocate, sourceRemove } from "./sources.ts";
import { stateClean, stateInit, stateReset } from "./state.ts";
import {
  profileDisable,
  profileEnable,
  profileApply,
  profileList,
  profileSave,
} from "./profiles.ts";
import { explore } from "./explore.ts";
import { init } from "./init.ts";
import { status } from "./status.ts";
import { sync } from "./sync.ts";
import { upgrade } from "./upgrade.ts";

/**
 * The specs of every command, each exactly once. Their order is the one a reader meets: the rows of
 * a help group, the top-level commands and the subcommands of a group follow it.
 */
export const commandSpecs = [
  init,
  guide,
  stateInit,
  sourceCheck,
  profileCheck,
  sourceAdd,
  projectAdd,
  adapterEnable,
  extensionEnable,
  profileList,
  bundleInspect,
  bundleCheck,
  doctor,
  status,
  catalog,
  sourceList,
  projectList,
  adapterList,
  extensionList,
  pickList,
  importList,
  projectHooksList,
  profileEnable,
  profileDisable,
  projectHooksEnable,
  projectHooksDisable,
  profileSave,
  bundleExport,
  profileApply,
  bundleApply,
  explore,
  pickInclude,
  pickExclude,
  pickRemove,
  sync,
  ...extensionSpecs.docs,
  ...extensionSpecs.scripts,
  importAdd,
  importRemove,
  importCheck,
  sourceRelocate,
  projectRename,
  projectRefresh,
  sourceRemove,
  projectRemove,
  adapterDisable,
  extensionDisable,
  stateClean,
  stateReset,
  upgrade,
] as const;

/** The spec of one command, the core's or an extension's. */
export type KnownSpec = (typeof commandSpecs)[number];

const owners: ReadonlyMap<string, Owner> = new Map(
  commandSpecs.map(({ tag, owner }) => [tag, owner]),
);

/** Who owns the command of a tag; a request a root flag selects is the core's. */
export const commandOwnerOf = (tag: string): Owner => owners.get(tag) ?? "core";
