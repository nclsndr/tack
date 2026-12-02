import { adapterCommands } from "./adapter.ts";
import { extensionCommands } from "./extension.ts";
import { catalogCommand } from "./catalog.ts";
import { checkCommand } from "./check.ts";
import type { Invocation } from "../commands/index.ts";
import { flagRequestCommands } from "./discovery.ts";
import { docsCommands } from "@tackup/extension-docs/commands";
import { doctorCommand } from "./doctor.ts";
import { exploreCommand } from "./explore.ts";
import { guideCommand } from "./guide.ts";
import { importCommands } from "./imports.ts";
import { initCommand } from "./init.ts";
import { pickCommands } from "./pick.ts";
import { profileCommands } from "./profiles.ts";
import { projectCommands } from "./projects.ts";
import type { AnySpec } from "@tackup/definitions";
import { fromExtension, type RoutesFor, routesOf, viewsOf } from "./route.ts";
import { viewKit } from "../human/view-kit.ts";
import type { HumanViews } from "../human/human-view.ts";
import { scriptCommands } from "@tackup/extension-scripts/commands";
import { sourceCommands } from "./sources.ts";
import { stateCommands } from "./state.ts";
import { statusCommand } from "./status.ts";
import { syncCommand } from "./sync.ts";
import { typesCommand } from "@tackup/extension-scripts/types-command";
import { upgradeCommands } from "./upgrade.ts";

export { PublicExit, type Route } from "./route.ts";

/**
 * The core commands built with the command builder, in the order of `coreSpecs`: each pairs its
 * spec with its run and its view.
 */
const coreCommands = [
  ...adapterCommands,
  ...extensionCommands,
  ...docsCommands(viewKit).map((command) => fromExtension<AnySpec>(command)),
  ...scriptCommands(viewKit).map((command) => fromExtension<AnySpec>(command)),
  fromExtension<AnySpec>(typesCommand(viewKit)),
  guideCommand,
  checkCommand,
  doctorCommand,
  catalogCommand,
  ...upgradeCommands,
  statusCommand,
  ...pickCommands,
  ...importCommands,
  ...sourceCommands,
  ...projectCommands,
  ...stateCommands,
  ...profileCommands,
  exploreCommand,
  syncCommand,
  initCommand,
] as const;

/**
 * Exactly one route per invocation kind: the commands' and the flag requests'. Envelope command
 * names come from the command declarations in `cli/commands/declarations.ts`, not from routes.
 */
export const routes: RoutesFor<Invocation["_tag"]> = routesOf([
  ...coreCommands,
  ...flagRequestCommands,
]);

/** The text view of every invocation: the commands' and the flag requests'. */
export const views = viewsOf([...coreCommands, ...flagRequestCommands]) satisfies HumanViews;
