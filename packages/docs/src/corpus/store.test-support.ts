import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** Every file under `folder`, by its path inside it, with its bytes: to tell that nothing wrote there. */
export const folderBytes = async (folder: string) => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() === true)
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
  return new Map(
    await Promise.all(
      files.map(async (path) => [path.slice(folder.length + 1), await readFile(path)] as const),
    ),
  );
};
