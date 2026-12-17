import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** What ends the name of a file that is not whole yet. */
const partialSuffix = ".partial";

/** The writes of this process that have not ended. */
const underWay = new Set<Promise<void>>();

/**
 * Writes `value` as JSON, private to this user, so a reader of `path` never sees half of it: whole
 * into a file beside it, then renamed. A failed write leaves nothing behind; a process that exits
 * in mid-write does, so await `writesSettled` before an exit.
 * @param options.compact - Writes the JSON on one line, for a large file no one reads by eye.
 */
export function writeWhole(
  path: string,
  value: unknown,
  options: { compact?: boolean } = {},
): Promise<void> {
  const write = writeThenRename(path, value, options).finally(() => underWay.delete(write));
  underWay.add(write);
  return write;
}

async function writeThenRename(path: string, value: unknown, options: { compact?: boolean }) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const partial = `${path}.${randomUUID()}${partialSuffix}`;
  try {
    const text = JSON.stringify(value, null, options.compact === true ? undefined : 2);
    await writeFile(partial, `${text}\n`, { mode: 0o600 });
    await rename(partial, path);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

/**
 * Resolves once no `writeWhole` of this process is under way, whether each one succeeded or failed:
 * from then on an exit leaves no half-written file.
 */
export async function writesSettled(): Promise<void> {
  while (underWay.size > 0) await Promise.allSettled(underWay);
}

/**
 * Removes the files a killed process left half written in `folder`. Call it only while nothing
 * writes there: it would take the file of a write under way too.
 */
export async function removeHalfWritten(folder: string): Promise<void> {
  const names = await readdir(folder).catch((): string[] => []);
  await Promise.all(
    names
      .filter((name) => name.endsWith(partialSuffix) === true)
      .map((name) => rm(join(folder, name), { force: true })),
  );
}
