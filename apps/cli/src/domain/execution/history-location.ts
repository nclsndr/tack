import { posixPath } from "../identity/portable.ts";
import { extensionDirectory } from "../state/extension-folders.ts";

/** Locates retained run history in the scripts extension's folder; deleting state removes it too. */
export const historyDirectory = (stateDirectory: string) =>
  posixPath.join(extensionDirectory(stateDirectory, "scripts"), "history");
