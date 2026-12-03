import { mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { withLock } from "./page-lock.ts";

let directory: string;
let path: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "tack-page-lock-"));
  path = join(directory, "drafts", "page.json");
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it("runs one action at a time, and leaves no lock", async () => {
  let running = 0;
  const most = await Promise.all(
    Array.from({ length: 5 }, () =>
      withLock(path, async () => {
        running += 1;
        const seen = running;
        await new Promise((resolve) => setTimeout(resolve, 40));
        running -= 1;
        return seen;
      }),
    ),
  );
  expect(most).toEqual([1, 1, 1, 1, 1]);
  expect(await readdir(join(directory, "drafts"))).toEqual([]);
});

it("gives the lock back when the action fails", async () => {
  await expect(withLock(path, () => Promise.reject(new Error("No")))).rejects.toThrow("No");
  expect(await withLock(path, async () => "next")).toBe("next");
});

it("takes a lock over that its reader left long ago", async () => {
  await withLock(path, async () => undefined);
  await writeFile(`${path}.lock`, "");
  const longAgo = new Date(Date.now() - 60_000);
  await utimes(`${path}.lock`, longAgo, longAgo);
  expect(await withLock(path, async () => "mine")).toBe("mine");
});

it("fails where no lock can be made", async () => {
  await writeFile(join(directory, "drafts"), "a file");
  await expect(withLock(path, async () => "never")).rejects.toThrow();
  await rm(join(directory, "drafts"));
  await expect(withLock(join(directory, "n".repeat(300)), async () => "never")).rejects.toThrow(
    "ENAMETOOLONG",
  );
});
