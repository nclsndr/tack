import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { scratchFolder, seedFiles, testFolder, withScratchFolder } from "./folders.ts";

describe("test folders", () => {
  it("seeds each file under its relative path, creating the folders on the way", async () => {
    const root = await testFolder({ "a.txt": "one", "nested/deeper/b.txt": "two" });
    await seedFiles(root, { "nested/c.txt": "three" });

    expect(await readFile(join(root, "a.txt"), "utf8")).toBe("one");
    expect(await readFile(join(root, "nested/deeper/b.txt"), "utf8")).toBe("two");
    expect(await readFile(join(root, "nested/c.txt"), "utf8")).toBe("three");
  });

  it("removes a test folder once its test finishes", async () => {
    let root = "";
    // Registered first, so it runs after the folder's own removal.
    onTestFinished(() => expect(existsSync(root)).toBe(false));
    root = await testFolder();

    expect(existsSync(root)).toBe(true);
  });

  it("removes a scratch folder after its run, even one that throws", async () => {
    let seen = "";
    await expect(
      withScratchFolder(async (root) => {
        seen = root;
        throw new Error("run failed");
      }),
    ).rejects.toThrow("run failed");

    expect(seen).not.toBe("");
    expect(existsSync(seen)).toBe(false);
  });

  it("keeps a scratch folder until it is removed", async () => {
    const { root, remove } = await scratchFolder({ "kept.txt": "kept" });
    expect(await readFile(join(root, "kept.txt"), "utf8")).toBe("kept");

    await remove();
    expect(existsSync(root)).toBe(false);
  });
});
