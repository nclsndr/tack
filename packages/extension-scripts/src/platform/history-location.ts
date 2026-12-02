import { extensionDirectory } from "@tackup/definitions";

/** Locates retained run history in the scripts extension's folder; deleting state removes it too. */
export const historyDirectory = (stateDirectory: string) =>
  `${extensionDirectory(stateDirectory, "scripts")}/history`;
