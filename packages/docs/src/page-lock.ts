/** Lets one reader at a time change a file, also across the reader sessions of several project roots. */
import { mkdir, open, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

/** How old a lock is when its reader is gone, in milliseconds: what it guards takes far less. */
const staleAfter = 10_000;

/** How long between two tries to take a lock, in milliseconds. */
const tryAgainAfter = 10;

const isCode = (error: unknown, code: string) =>
  error instanceof Error && "code" in error && error.code === code;

/** Creates `lock`; `false` when another reader holds it. */
async function take(lock: string): Promise<boolean> {
  try {
    await (await open(lock, "wx", 0o600)).close();
    return true;
  } catch (error) {
    if (isCode(error, "EEXIST") === false) throw error;
    return false;
  }
}

/** Removes a lock whose reader was killed while it held it. */
async function removeStale(lock: string): Promise<void> {
  const held = await stat(lock).catch(() => undefined);
  if (held !== undefined && Date.now() - held.mtimeMs > staleAfter) await rm(lock, { force: true });
}

/** Runs `action` while no other reader runs one for `path`, whose folder it makes. */
export async function withLock<A>(path: string, action: () => Promise<A>): Promise<A> {
  const lock = `${path}.lock`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  // A loop: each try waits for the one before.
  while ((await take(lock)) === false) {
    await removeStale(lock);
    await pause(tryAgainAfter);
  }
  try {
    return await action();
  } finally {
    await rm(lock, { force: true });
  }
}
