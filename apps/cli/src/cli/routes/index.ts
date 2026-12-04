import { adapterCommands } from "./adapter.ts";
import { extensionCommands } from "./extension.ts";
import { catalogCommand } from "./catalog.ts";
import { checkCommands } from "./check.ts";
import type { Invocation } from "../commands/index.ts";
import { flagRequestCommands } from "./discovery.ts";
import { doctorCommand } from "./doctor.ts";
import { exploreCommand } from "./explore.ts";
import { guideCommand } from "./guide.ts";
import { importCommands } from "./imports.ts";
import { initCommand } from "./init.ts";
import { pickCommands } from "./pick.ts";
import { profileCommands } from "./profiles.ts";
import { projectCommands } from "./projects.ts";
import type { AnySpec } from "@tackup/definitions";
import type { LoadedExtension } from "../envelope/loaded-extensions.ts";
import { fromExtension, type RoutesFor, routesOf, viewsOf } from "./route.ts";
import { viewKit } from "../human/view-kit.ts";
import type { HumanViews } from "../human/human-view.ts";
import { sourceCommands } from "./sources.ts";
import { stateCommands } from "./state.ts";
import { statusCommand } from "./status.ts";
import { syncCommand } from "./sync.ts";
import { upgradeCommands } from "./upgrade.ts";

export { PublicExit, type Route } from "./route.ts";

/**
 * The core commands built with the command builder, in the order of `commandSpecs`: each pairs its
 * spec with its run and its view.
 */
const coreCommands = [
  ...adapterCommands,
  ...extensionCommands,
  guideCommand,
  ...checkCommands,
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
 * Exactly one route and one view per invocation kind of the core and of the loaded extensions:
 * the commands' and the flag requests'. A command of an extension that is off never reaches a
 * route: the parser refuses it first. Envelope command names come from the command declarations in
 * `cli/commands/declarations.ts`, not from routes.
 */
export const assembled = (extensions: ReadonlyArray<LoadedExtension>) => {
  const commands = [
    ...coreCommands,
    ...flagRequestCommands,
    ...extensions.flatMap((extension) =>
      extension.commands(viewKit).map((command) => fromExtension<AnySpec>(command)),
    ),
  ];
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each loaded extension adds the routes of its own tags; an off extension's tags are never routed.
    routes: routesOf(commands) as RoutesFor<Invocation["_tag"]>,
    views: viewsOf(commands) satisfies HumanViews,
  };
};
