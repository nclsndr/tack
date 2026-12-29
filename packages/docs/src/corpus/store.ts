/**
 * The reader cache's `build/` folder, which only the serving session writes and one-shot commands
 * read. Its manifest names the key everything in the folder was written under; its `corpus/` folder
 * keeps each page's facts between sessions.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Option, Schema } from "effect";
import { removeHalfWritten, writeWhole } from "../write-whole.ts";
import type { PageFacts } from "./facts.ts";

/** The build folder of the reader cache at `cacheDirectory`, the folder its key versions. */
export const buildCacheOf = (cacheDirectory: string) => join(cacheDirectory, "build");

/** The manifest's name in the folder. */
const manifestFile = "cache.json";

/** What a JSON file holds, as `decode` reads it, or `undefined` when it is missing or unreadable. */
const readDecoded = async <A>(path: string, decode: (input: unknown) => Option.Option<A>) =>
  Option.getOrUndefined(decode(await readFile(path, "utf8").catch(() => undefined)));

/**
 * What decides whether the folder is kept: the key in its manifest. The manifest also says when the
 * key was set, for whoever debugs the cache.
 */
const decodeManifest = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ key: Schema.String })),
);

/** The key the folder at `buildCache` was written under, or `undefined` when no manifest says. */
const writtenKey = async (buildCache: string) =>
  (await readDecoded(join(buildCache, manifestFile), decodeManifest))?.key;

/**
 * Makes `buildCache` hold only what was written under `key`. A folder whose manifest names `key`
 * stays as it is; any other, a missing or unreadable manifest included, is emptied, then given a
 * manifest that names `key`. Call it holding the session's lock, before anything reads the folder.
 */
export async function claimBuildCache(buildCache: string, key: string): Promise<void> {
  if ((await writtenKey(buildCache)) === key) return;
  await rm(buildCache, { recursive: true, force: true });
  await writeWhole(join(buildCache, manifestFile), { key, written: new Date().toISOString() });
}

/**
 * Facts as the file holds them. They were written by the reader code the build cache's key names,
 * so only their outline is checked: a rebuild that fails on them analyzes the page again.
 */
const StoredFacts = Schema.declare(
  (value: unknown): value is PageFacts =>
    typeof value === "object" &&
    value !== null &&
    "blocks" in value &&
    Array.isArray(value.blocks) === true &&
    "links" in value &&
    Array.isArray(value.links) === true &&
    "icons" in value &&
    Array.isArray(value.icons) === true &&
    "moduleImports" in value &&
    Array.isArray(value.moduleImports) === true &&
    "checks" in value &&
    typeof value.checks === "object" &&
    value.checks !== null,
);

/** One path an analysis probed, the file it resolved to, and that file's digest, `null` for none. */
const StoredRead = Schema.Tuple([
  Schema.String,
  Schema.NullOr(Schema.String),
  Schema.NullOr(Schema.String),
]);

/** One path an analysis probed, the file it resolved to, and that file's digest, `null` for none. */
export type Read = typeof StoredRead.Type;

/** One page as a store keeps it: the digest of its text, what its analysis read, its facts. */
const StoredEntrySchema = Schema.Struct({
  digest: Schema.NullOr(Schema.String),
  reads: Schema.Array(StoredRead),
  facts: StoredFacts,
});

/** One page as a store keeps it: the digest of its text, what its analysis read, its facts. */
export type StoredEntry = typeof StoredEntrySchema.Type;

/** Stored entries by analysis key, then by page path. */
export type StoredEntries = ReadonlyMap<string, ReadonlyMap<string, StoredEntry>>;

/** One store file: the analysis key it was written under, and its entries by page path. */
const StoredFile = Schema.Struct({
  key: Schema.String,
  entries: Schema.Array(Schema.Tuple([Schema.String, StoredEntrySchema])),
});

const decodeStoredFile = Schema.decodeUnknownOption(Schema.fromJsonString(StoredFile));

/** Where a corpus loader keeps its entries between sessions. */
export type CorpusStore = {
  /** The entries kept under an analysis key, by page path: none when nothing readable is kept. */
  readonly read: (key: string) => Promise<ReadonlyMap<string, StoredEntry>>;
  /**
   * Keeps the entries of each changed key, and drops a changed key that has none left. A read-only
   * store has none: whoever only reads the cache never writes it.
   */
  readonly write?: (entries: StoredEntries, changed: ReadonlySet<string>) => void;
};

/** The folder of the build cache that holds one file per analysis key. */
const corpusFolderOf = (buildCache: string) => join(buildCache, "corpus");

/**
 * Removes the files an engine killed in mid-write left half written in `buildCache`. Call it
 * holding the session's lock, once the engine has ended.
 */
export async function removeHalfWrittenCache(buildCache: string): Promise<void> {
  await Promise.all([buildCache, corpusFolderOf(buildCache)].map(removeHalfWritten));
}

/** The name of the file an analysis key's entries are kept in. */
const nameOf = (key: string) =>
  `${createHash("sha256").update(key).digest("hex").slice(0, 24)}.json`;

/** The entries the build cache keeps under `key`: none when its file is missing or unreadable. */
const readKept = async (buildCache: string, key: string) => {
  const stored = await readDecoded(join(corpusFolderOf(buildCache), nameOf(key)), decodeStoredFile);
  return new Map(stored?.key === key ? stored.entries : []);
};

/**
 * A store of one JSON file per analysis key in the `corpus/` folder of `buildCache`, so a resource
 * whose pages did not change is not written again. It writes `delay` milliseconds after the last
 * load that changed something, each file whole, and `flush` writes at once what is waiting. Its
 * first write also drops the file of every key the session never read: a resource detached, or
 * under other settings since. Only the session holding the reader cache's lock may write it.
 */
export function fileCorpusStore(buildCache: string, options: { delay?: number } = {}) {
  const folder = corpusFolderOf(buildCache);
  /** The files of the keys this session read or wrote. */
  const known = new Set<string>();
  let swept = false;
  let waiting: { entries: StoredEntries; changed: Set<string> } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The flushes in order, so a later write of a file never lands before an earlier one. */
  let writing = Promise.resolve();

  /**
   * Removes what a stopped session's write left half done, none of this store's being under way,
   * and on the first write the files of keys this session never read.
   */
  const sweep = async () => {
    await removeHalfWritten(folder);
    if (swept === true) return;
    swept = true;
    const names = await readdir(folder).catch((): string[] => []);
    const unread = names.filter(
      (name) => name.endsWith(".json") === true && known.has(name) === false,
    );
    await Promise.all(unread.map((name) => rm(join(folder, name), { force: true })));
  };

  const flush = (): Promise<void> => {
    clearTimeout(timer);
    const job = waiting;
    waiting = undefined;
    if (job === undefined) return writing;
    job.changed.forEach((key) => known.add(nameOf(key)));
    // A failed earlier flush does not stop this one.
    writing = writing
      .catch(() => undefined)
      .then(async () => {
        await sweep();
        await Promise.all(
          [...job.changed].map((key) => {
            const kept = job.entries.get(key);
            return kept === undefined || kept.size === 0
              ? rm(join(folder, nameOf(key)), { force: true })
              : writeWhole(
                  join(folder, nameOf(key)),
                  { key, entries: [...kept] },
                  { compact: true },
                );
          }),
        );
      });
    return writing;
  };

  return {
    read: (key: string) => {
      known.add(nameOf(key));
      return readKept(buildCache, key);
    },
    write: (entries: StoredEntries, changed: ReadonlySet<string>) => {
      waiting = { entries, changed: new Set([...(waiting?.changed ?? []), ...changed]) };
      clearTimeout(timer);
      // A write that fails leaves the cache as it was: the next session analyzes what is missing.
      timer = setTimeout(() => void flush().catch(() => undefined), options.delay ?? 1000);
      timer.unref();
    },
    flush,
  } satisfies CorpusStore & { flush: () => Promise<void> };
}

/**
 * The entries of the build cache at `buildCache`, for a command that reads the cache without holding
 * it. It has no `write`, so nothing that loads through it changes the cache. A folder written under
 * another key than `key`, or with no manifest, reads as empty: the load then analyzes every page.
 * `key` is asked for only once a manifest is found.
 */
export function readOnlyCorpusStore(
  buildCache: string,
  key: () => string,
): Pick<CorpusStore, "read"> {
  let current: Promise<boolean> | undefined;
  return {
    read: async (analysisKey) => {
      // A key that cannot be computed reads as empty too: the load then analyzes every page.
      current ??= writtenKey(buildCache).then((written) => {
        try {
          return written !== undefined && written === key();
        } catch {
          return false;
        }
      });
      return (await current) === true ? readKept(buildCache, analysisKey) : new Map();
    },
  };
}
