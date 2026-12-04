import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { digest } from "./plan.ts";

/** One file of a folder, by its path in it, with the SHA-256 of its bytes. */
type HashedFile = { path: string; sha256: string };

/** Hash every file of a folder, sorted by path; anything but a regular file is refused. */
export async function hashFiles(directory: string, prefix = ""): Promise<HashedFile[]> {
  const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return (
    await Promise.all(
      entries.map(async (entry) => {
        const path = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
        const location = join(directory, entry.name);
        if (entry.isDirectory()) return await hashFiles(location, path);
        if (entry.isFile() === false)
          throw new Error(`Delivered files must be regular files: ${path}`);
        return [
          {
            path,
            sha256: createHash("sha256")
              .update(await readFile(location))
              .digest("hex"),
          },
        ];
      }),
    )
  ).flat();
}

/** One SHA-256 for a folder's files: their paths and their own SHA-256s. */
export const filesDigest = (files: readonly HashedFile[]) => digest(JSON.stringify(files));
