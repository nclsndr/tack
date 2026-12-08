import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claimBuildCache } from "./store.ts";

let directory: string;
let build: string;

/** A build cache as a previous session left it: Rspack's store and the page stamps. */
const leftBehind = async () => {
  await mkdir(join(build, "reader", "rspack"), { recursive: true });
  await writeFile(join(build, "reader", "rspack", "meta.pack"), "store");
  await mkdir(join(build, "stamps"), { recursive: true });
  await writeFile(join(build, "stamps", "page.json"), "{}");
};

const manifest = async () => JSON.parse(await readFile(join(build, "cache.json"), "utf8"));

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "tack-reader-build-cache-"));
  build = join(directory, "build");
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("claimBuildCache", () => {
  it("keeps everything a session with the same key wrote", async () => {
    await claimBuildCache(build, "key-1");
    await leftBehind();
    const before = await manifest();

    await claimBuildCache(build, "key-1");

    expect(await manifest()).toEqual(before);
    expect((await readdir(build)).sort()).toEqual(["cache.json", "reader", "stamps"]);
  });

  it("empties the folder under another key, then names the new key", async () => {
    await claimBuildCache(build, "key-1");
    await leftBehind();

    await claimBuildCache(build, "key-2");

    expect(await readdir(build)).toEqual(["cache.json"]);
    expect(await manifest()).toEqual({ key: "key-2", written: expect.any(String) });
  });

  it.each([
    ["no manifest, as before the cache had a key", undefined],
    ["a truncated manifest", '{"key": "key-1"'],
    ["a manifest of another shape", '{"version": 3}'],
  ])("empties the folder with %s", async (_, text) => {
    await leftBehind();
    if (text !== undefined) await writeFile(join(build, "cache.json"), text);

    await claimBuildCache(build, "key-1");

    expect(await readdir(build)).toEqual(["cache.json"]);
    expect(await manifest()).toEqual({ key: "key-1", written: expect.any(String) });
  });

  it("creates the folder, private to this user", async () => {
    await claimBuildCache(build, "key-1");

    expect((await stat(build)).mode & 0o777).toBe(0o700);
    expect(await manifest()).toEqual({ key: "key-1", written: expect.any(String) });
  });
});
