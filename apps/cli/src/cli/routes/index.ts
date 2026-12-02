import { adapterCommands } from "./adapter.ts";
import { extensionCommands } from "./extension.ts";
import { catalogCommand } from "./catalog.ts";
import { checkCommand } from "./check.ts";
import type { Invocation } from "../commands/index.ts";
import { discoveryRoutes } from "./discovery.ts";
import { docsCommands } from "./docs.ts";
import { doctorCommand } from "./doctor.ts";
import { exploreRoutes } from "./explore.ts";
import { guideCommand } from "./guide.ts";
import { importRoutes } from "./imports.ts";
import { initRoutes } from "./init.ts";
import { pickRoutes } from "./pick.ts";
import { profileRoutes } from "./profiles.ts";
import { projectRoutes } from "./projects.ts";
import { type RoutesFor, routesOf, viewsOf } from "./route.ts";
import { humanViews } from "../human/render.ts";
import type { HumanViews } from "../human/human-view.ts";
import { scriptCommands } from "./script.ts";
import { sourceRoutes } from "./sources.ts";
import { stateRoutes } from "./state.ts";
import { statusRoutes } from "./status.ts";
import { syncRoutes } from "./sync.ts";
import { typesCommand } from "./types.ts";
import { upgradeCommands } from "./upgrade.ts";

export { PublicExit, type Route } from "./route.ts";

/**
 * The core commands built with the command builder, in the order of `coreSpecs`: each pairs its
 * spec with its run and its view.
 */
const coreCommands = [
  ...adapterCommands,
  ...extensionCommands,
  ...docsCommands,
  ...scriptCommands,
  typesCommand,
  guideCommand,
  checkCommand,
  doctorCommand,
  catalogCommand,
  ...upgradeCommands,
] as const;

/**
 * Exactly one route per invocation kind: the built commands' and the declared ones'. Envelope
 * command names come from the command declarations in `cli/commands/declarations.ts`, not from
 * routes.
 */
export const routes: RoutesFor<Invocation["_tag"]> = {
  ...routesOf(coreCommands),
  ...discoveryRoutes,
  ...exploreRoutes,
  ...importRoutes,
  ...initRoutes,
  ...pickRoutes,
  ...profileRoutes,
  ...projectRoutes,
  ...sourceRoutes,
  ...stateRoutes,
  ...statusRoutes,
  ...syncRoutes,
};

/** The text view of every invocation: the built commands' and the declared ones'. */
export const views = { ...humanViews, ...viewsOf(coreCommands) } satisfies HumanViews;
