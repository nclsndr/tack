import type { ExtensionId } from "@tackup/definitions";
import { posixPath } from "../identity/portable.ts";

/** The folder that holds every extension's files beside the state; deleting state deletes it. */
export const extensionsDirectory = (stateDirectory: string) =>
  posixPath.join(stateDirectory, "extensions");

/** The folder that holds one extension's files, whether the extension is on or off. */
export const extensionDirectory = (stateDirectory: string, id: ExtensionId) =>
  posixPath.join(extensionsDirectory(stateDirectory), id);
