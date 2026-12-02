import type { ExtensionId } from "./extensions.ts";

/** The folder that holds every extension's files beside the state; deleting state deletes it. */
export const extensionsDirectory = (stateDirectory: string) => `${stateDirectory}/extensions`;

/** The folder that holds one extension's files, whether the extension is on or off. */
export const extensionDirectory = (stateDirectory: string, id: ExtensionId) =>
  `${extensionsDirectory(stateDirectory)}/${id}`;
