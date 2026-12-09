import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Writes `value` as JSON, private to this user, so a reader of `path` never sees half of it: whole
 * into a file beside it, then renamed. A failed write leaves nothing behind.
 * @param options.compact - Writes the JSON on one line, for a large file no one reads by eye.
 */
export async function writeWhole(
  path: string,
  value: unknown,
  options: { compact?: boolean } = {},
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const partial = `${path}.${randomUUID()}.partial`;
  try {
    const text = JSON.stringify(value, null, options.compact === true ? undefined : 2);
    await writeFile(partial, `${text}\n`, { mode: 0o600 });
    await rename(partial, path);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}
