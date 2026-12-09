import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentFacts } from "./facts.ts";
import {
  readOnlyCorpusStore,
  claimBuildCache,
  fileCorpusStore,
  type StoredEntry,
} from "./store.ts";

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

/** A stored document titled `title`, of no blocks. */
const storedEntry = (title: string): StoredEntry => {
  const facts: DocumentFacts = {
    title,
    metadata: { title, tags: [] },
    imports: [],
    blocks: [],
    links: [],
    icons: [],
    checks: { icons: [], components: [] },
  };
  return { digest: "digest", reads: [["/docs/part.ts", "/docs/part.ts", "part"]], facts };
};

/** Entries under each key, from `[key, path, title]` rows. */
const entriesOf = (rows: ReadonlyArray<readonly [string, string, string]>) =>
  rows.reduce(
    (byKey, [key, path, title]) =>
      byKey.set(key, new Map(byKey.get(key) ?? []).set(path, storedEntry(title))),
    new Map<string, ReadonlyMap<string, StoredEntry>>(),
  );

describe("fileCorpusStore", () => {
  const folder = () => join(directory, "corpus");

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives back what it wrote, one file per key, in a new session", async () => {
    const store = fileCorpusStore(directory);
    const entries = entriesOf([
      ["resource-a", "/docs/a.mdx", "A"],
      ["resource-b", "/docs/b.mdx", "B"],
    ]);
    store.write(entries, new Set(["resource-a", "resource-b"]));
    await store.flush();

    const next = fileCorpusStore(directory);

    expect(await next.read("resource-a")).toEqual(entries.get("resource-a"));
    expect(await next.read("resource-b")).toEqual(entries.get("resource-b"));
    expect(await readdir(folder())).toHaveLength(2);
  });

  it("writes the last entries once for every key changed since the last write", async () => {
    const store = fileCorpusStore(directory);
    store.write(entriesOf([["resource-a", "/docs/a.mdx", "First"]]), new Set(["resource-a"]));
    const last = entriesOf([
      ["resource-a", "/docs/a.mdx", "Second"],
      ["resource-b", "/docs/b.mdx", "B"],
    ]);
    store.write(last, new Set(["resource-b"]));
    await store.flush();

    expect(await store.read("resource-a")).toEqual(last.get("resource-a"));
    expect(await store.read("resource-b")).toEqual(last.get("resource-b"));
  });

  it("removes the file of a changed key that has no entry left", async () => {
    const store = fileCorpusStore(directory);
    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    await store.flush();
    store.write(new Map(), new Set(["resource-a"]));
    await store.flush();

    expect(await readdir(folder())).toEqual([]);
    expect(await store.read("resource-a")).toEqual(new Map());
  });

  it.each([
    ["no file", undefined],
    ["a truncated file", (text: string) => text.slice(0, text.length / 2)],
    ["a file another key wrote", (text: string) => text.replace('"resource-a"', '"resource-b"')],
    ["facts of another outline", (text: string) => text.replaceAll('"blocks":[]', '"blocks":7')],
  ])("reads nothing from %s", async (_, damage) => {
    const store = fileCorpusStore(directory);
    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    await store.flush();
    const [file = ""] = await readdir(folder());
    const text = await readFile(join(folder(), file), "utf8");
    if (damage === undefined) await rm(join(folder(), file));
    else await writeFile(join(folder(), file), damage(text));

    expect(await store.read("resource-a")).toEqual(new Map());
  });

  it("writes on its own once loads have been quiet for its delay", async () => {
    vi.useFakeTimers();
    const store = fileCorpusStore(directory, { delay: 500 });
    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));

    vi.advanceTimersByTime(500);
    await store.flush();

    expect(await store.read("resource-a")).toEqual(
      entriesOf([["resource-a", "/docs/a.mdx", "A"]]).get("resource-a"),
    );
  });

  it("stays ready after a quiet write that failed", async () => {
    vi.useFakeTimers();
    await writeFile(folder(), "a file where the folder goes");
    const store = fileCorpusStore(directory, { delay: 500 });
    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    vi.advanceTimersByTime(500);
    await expect(store.flush()).rejects.toThrow();
    await rm(folder());

    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    await store.flush();

    expect((await store.read("resource-a")).size).toBe(1);
  });

  it("drops on its first write the file of every key the session never read", async () => {
    const earlier = fileCorpusStore(directory);
    earlier.write(
      entriesOf([
        ["detached", "/docs/old.mdx", "Old"],
        ["resource-a", "/docs/a.mdx", "A"],
      ]),
      new Set(["detached", "resource-a"]),
    );
    await earlier.flush();
    const store = fileCorpusStore(directory);
    const kept = await store.read("resource-a");

    store.write(entriesOf([["resource-b", "/docs/b.mdx", "B"]]), new Set(["resource-b"]));
    await store.flush();

    expect(await readdir(folder())).toHaveLength(2);
    expect(await store.read("resource-a")).toEqual(kept);
    expect(await store.read("detached")).toEqual(new Map());
  });

  it("removes what a stopped session's write left half done", async () => {
    await mkdir(folder(), { recursive: true });
    await writeFile(join(folder(), "resource-a.json.0000.partial"), '{"key":');
    const store = fileCorpusStore(directory);

    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    await store.flush();

    expect((await readdir(folder())).filter((name) => name.endsWith(".partial"))).toEqual([]);
  });

  it("writes again after a write that failed", async () => {
    await writeFile(folder(), "a file where the folder goes");
    const store = fileCorpusStore(directory);
    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    await expect(store.flush()).rejects.toThrow();
    await rm(folder());

    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    await store.flush();

    expect((await store.read("resource-a")).size).toBe(1);
  });
});

describe("readOnlyCorpusStore", () => {
  /** A build cache claimed under `key`, whose store kept one entry under `resource-a`. */
  const kept = async (key: string) => {
    await claimBuildCache(build, key);
    const store = fileCorpusStore(build);
    store.write(entriesOf([["resource-a", "/docs/a.mdx", "A"]]), new Set(["resource-a"]));
    await store.flush();
  };

  it("reads what the session kept under the same key", async () => {
    await kept("key-1");

    const read = await readOnlyCorpusStore(build, () => "key-1").read("resource-a");

    expect(read).toEqual(entriesOf([["resource-a", "/docs/a.mdx", "A"]]).get("resource-a"));
  });

  it("reads nothing from a folder another reader code wrote", async () => {
    await kept("key-1");

    expect(await readOnlyCorpusStore(build, () => "key-2").read("resource-a")).toEqual(new Map());
  });

  it("reads nothing, and asks no key, from a project never served", async () => {
    const key = vi.fn(() => "key-1");

    expect(await readOnlyCorpusStore(build, key).read("resource-a")).toEqual(new Map());
    expect(key).not.toHaveBeenCalled();
  });

  it("reads nothing when the key cannot be computed", async () => {
    await kept("key-1");
    const store = readOnlyCorpusStore(build, () => {
      throw new Error("No checkout to digest.");
    });

    expect(await store.read("resource-a")).toEqual(new Map());
  });

  it("asks the key once for every analysis key it reads", async () => {
    await kept("key-1");
    const key = vi.fn(() => "key-1");
    const store = readOnlyCorpusStore(build, key);

    await Promise.all([store.read("resource-a"), store.read("resource-b")]);

    expect(key).toHaveBeenCalledTimes(1);
  });
});
