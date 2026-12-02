import type { ExtensionId } from "@tackup/definitions";
import { posixPath } from "../identity/portable.ts";

/** The folder that holds every extension's files beside the state; deleting state deletes it. */
export const extensionsDirectory = (stateDirectory: string) =>
  posixPath.join(stateDirectory, "extensions");

/** The folder that holds one extension's files, whether the extension is on or off. */
export const extensionDirectory = (stateDirectory: string, id: ExtensionId) =>
  posixPath.join(extensionsDirectory(stateDirectory), id);

/**
 * The folder where an older Tack kept run history, beside the state rather than in its
 * extension's folder. The scripts extension adopts it; deleting state deletes it.
 */
export const legacyHistoryDirectory = (stateDirectory: string) =>
  posixPath.join(stateDirectory, "history");
