import { readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { testFolder } from "@tackup/test-kit/folders";
import { withLock } from "./page-lock.ts";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, stat: vi.fn(actual.stat) };
});

let directory: string;
let path: string;
beforeEach(async () => {
  directory = await testFolder();
  path = join(directory, "drafts", "page.json");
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

it("takes a lock its reader gives back just before its age is read", async () => {
  await withLock(path, async () => undefined);
  await writeFile(`${path}.lock`, "");
  vi.mocked(stat).mockImplementationOnce(async (lock) => {
    await rm(lock);
    return stat(lock);
  });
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
