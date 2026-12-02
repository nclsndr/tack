import type { ExtensionId } from "@tackup/definitions";
import { catalog } from "./catalog.ts";
import { check } from "./check.ts";
import { guide } from "./guide.ts";
import { Command } from "effect/cli";
import { pickList } from "./pick.ts";
import { docsList } from "./docs-specs.ts";
import { importList } from "./imports.ts";
import { stateGroup } from "./state.ts";
import { status } from "./status.ts";
import { projectList } from "./projects.ts";
import { doctor } from "./doctor.ts";
import { exploreCommand } from "./explore.ts";
import { adapterList } from "./adapter.ts";
import { extensionList } from "./extension.ts";
import { groupCommand, leafCommand, parentCommand } from "./command-builder.ts";
import { scriptGroup, types } from "./script-specs.ts";
import { syncCommand } from "./sync.ts";
import { upgrade } from "./upgrade.ts";
import { rootCommand } from "./root-command.ts";
import { sourceList } from "./sources.ts";
import { initCommand } from "./init.ts";
import { profileList } from "./profiles.ts";

/** One extension's commands, and whether they are in the grammar of a given enabled set. */
const extensionGroup = <Group>(owner: ExtensionId, group: Group) => ({ owner, group });

const docsGroupCommand = extensionGroup("docs", groupCommand(docsList));
const scriptGroupCommand = extensionGroup("scripts", parentCommand(scriptGroup));
const typesLeafCommand = extensionGroup("scripts", leafCommand(types));

/** The command tree for one set of enabled extensions: an off extension's commands are absent. */
const makeTree = (enabled: ReadonlySet<ExtensionId>) =>
  rootCommand.pipe(
    Command.withSubcommands([
      initCommand,
      leafCommand(guide),
      leafCommand(check),
      leafCommand(doctor),
      ...(enabled.has(docsGroupCommand.owner) ? [docsGroupCommand.group] : []),
      ...(enabled.has(scriptGroupCommand.owner) ? [scriptGroupCommand.group] : []),
      ...(enabled.has(typesLeafCommand.owner) ? [typesLeafCommand.group] : []),
      groupCommand(sourceList),
      leafCommand(catalog),
      exploreCommand,
      groupCommand(profileList),
      groupCommand(importList),
      groupCommand(projectList),
      groupCommand(pickList),
      groupCommand(adapterList),
      groupCommand(extensionList),
      syncCommand,
      leafCommand(status),
      parentCommand(stateGroup),
      groupCommand(upgrade),
    ]),
  );

const trees = new Map<string, ReturnType<typeof makeTree>>();

/**
 * The complete Tack command grammar for the extensions enabled on this machine. The parser runs
 * it, and help describes it, so the published grammar cannot drift from the accepted one.
 */
export const tackCommandFor = (enabled: ReadonlySet<ExtensionId>) => {
  const key = [...enabled].sort().join(",");
  const tree = trees.get(key) ?? makeTree(enabled);
  trees.set(key, tree);
  return tree;
};
