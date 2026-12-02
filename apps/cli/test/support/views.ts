import docsExtension from "@tackup/extension-docs";
import scriptsExtension from "@tackup/extension-scripts";
import { asLoaded } from "../../src/cli/envelope/loaded-extensions.ts";
import { assembled } from "../../src/cli/routes/index.ts";

/**
 * The extensions a machine with every extension enabled loads, as the core runs them. Tests that
 * need one extension's commands, slots or explorer changes read them here.
 */
export const allExtensions = [docsExtension, scriptsExtension].map(asLoaded);

/**
 * The route and text view of every command of the core and of every extension, as the host builds
 * them on a machine with every extension enabled. Route and view tests use them unless they pass
 * their own.
 */
export const { routes, views } = assembled(allExtensions);
