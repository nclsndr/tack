import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { testFolder } from "@tackup/test-kit/folders";
import { writesSettled, writeWhole } from "./write-whole.ts";

let directory: string;

beforeEach(async () => {
  directory = await testFolder();
});

it("replaces a file instead of writing into it, private to this user", async () => {
  const path = join(directory, "drafts", "page.json");
  await writeWhole(path, { note: "first" });
  const before = await stat(path);
  await writeWhole(path, { note: "second" });
  const after = await stat(path);
  expect(after.ino).not.toBe(before.ino);
  expect(after.mode & 0o777).toBe(0o600);
  expect((await stat(join(directory, "drafts"))).mode & 0o777).toBe(0o700);
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ note: "second" });
  expect(await readdir(join(directory, "drafts"))).toEqual(["page.json"]);
});

it.each([
  { compact: false, text: '{\n  "note": "first"\n}\n' },
  { compact: true, text: '{"note":"first"}\n' },
])("writes JSON on one line only when asked (compact $compact)", async ({ compact, text }) => {
  const path = join(directory, "page.json");
  await writeWhole(path, { note: "first" }, { compact });
  expect(await readFile(path, "utf8")).toBe(text);
});

it("settles once every write under way has ended, one that fails and one begun meanwhile included", async () => {
  await mkdir(join(directory, "blocked.json", "full"), { recursive: true });
  const failed = writeWhole(join(directory, "blocked.json"), {}).catch(() => "failed");
  const last = writeWhole(join(directory, "first.json"), {}).then(() =>
    writeWhole(join(directory, "second.json"), {}),
  );

  await writesSettled();

  expect((await readdir(directory)).sort()).toEqual(["blocked.json", "first.json", "second.json"]);
  expect(await failed).toBe("failed");
  await last;
});

it("leaves nothing beside a path it cannot write", async () => {
  await mkdir(join(directory, "page.json", "full"), { recursive: true });
  await expect(writeWhole(join(directory, "page.json"), {})).rejects.toThrow("page.json");
  expect(await readdir(directory)).toEqual(["page.json"]);
});
