/**
 * The corpus loader: keeps each analyzed document with what it was analyzed from, and reuses it
 * while every file its analysis read is unchanged. Which files are documents is still decided by
 * the walk on every load; a stale entry costs one analysis and is never served. With a store, the
 * entries outlive the session: a later session rebuilds each unchanged document from its facts.
 */
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import type { ParsedTrees } from "../parsed-source.ts";
import type { ReaderDocument } from "../types.ts";
import type { DocumentFacts } from "./facts.ts";
import type { CorpusStore, Read, StoredEntries, StoredEntry } from "./store.ts";

/** What a path resolved to: the real file, and its text when it can be read. */
type Probe = { readonly real: string; readonly text: string | undefined } | undefined;

/** Resolves a path as an import does: its real path, then its text. A missing path is `undefined`. */
async function probeFile(path: string): Promise<Probe> {
  const real = await realpath(path).catch(() => undefined);
  if (real === undefined) return undefined;
  return { real, text: await readFile(real, "utf8").catch(() => undefined) };
}

/** How one analysis reads the files a document imports. */
export type AnalysisReads = { readonly probe: (path: string) => Promise<Probe> };

/** Reads every path from disk, recording nothing: for a page compile, which keeps no entry. */
export const directReads: AnalysisReads = { probe: probeFile };

/** A file's content digest, `null` for a file that cannot be read. */
const digestOf = (text: string | undefined) =>
  text === undefined ? null : createHash("sha256").update(text).digest("base64url");

/** What probing `path` found, as a read is recorded and compared. */
const readOf = (path: string, found: Probe): Read => [
  path,
  found?.real ?? null,
  digestOf(found?.text),
];

/**
 * Probes each path once for one load: a file many documents import is read once per load, and
 * every analysis and check of that load sees the same text.
 */
function loadProbes() {
  const probes = new Map<string, Promise<Probe>>();
  return (path: string) => {
    const known = probes.get(path);
    if (known !== undefined) return known;
    const probed = probeFile(path);
    probes.set(path, probed);
    return probed;
  };
}

/** The reads of one analysis, through its load's probes, and the paths it probed. */
function recordedReads(probe: (path: string) => Promise<Probe>) {
  const paths = new Set<string>();
  return {
    probe: (path: string) => {
      paths.add(path);
      return probe(path);
    },
    recorded: (): Promise<readonly Read[]> =>
      Promise.all([...paths].map(async (path) => readOf(path, await probe(path)))),
  };
}

/** What one analysis of a document gives the loader. */
type AnalyzedDocument = {
  /** The document as it is served. */
  readonly document: ReaderDocument;
  readonly facts: DocumentFacts;
  /** The document's own text. */
  readonly source: string;
};

/** Analyzes the document at a path, reading its imports through `reads` and parsing into `trees`. */
export type Analyze = (reads: AnalysisReads, trees: ParsedTrees) => Promise<AnalyzedDocument>;

/**
 * Rebuilds the document at a path from its facts and the text of each file its blocks were cut
 * from, by path: what an analysis of the same files gives.
 */
export type Rebuild = (facts: DocumentFacts, texts: ReadonlyMap<string, string>) => ReaderDocument;

/** A document kept with what it was analyzed from, and the document once built in this session. */
type Entry = StoredEntry & {
  readonly key: string;
  readonly path: string;
  readonly document?: ReaderDocument;
};

/** One corpus load through a loader. */
export type CorpusLoad = {
  /**
   * The document at `path`, reused when the document and every file its analysis read are unchanged,
   * analyzed otherwise.
   * @param key - Everything beyond the files that the analysis depends on, such as the resource
   *   and its metadata vocabulary: an entry is kept under its key and found only under the same one.
   * @param rebuild - How a document a store kept is rebuilt once its files are found unchanged.
   */
  readonly document: (
    key: string,
    path: string,
    analyze: Analyze,
    rebuild: Rebuild,
  ) => Promise<ReaderDocument>;
};

/** A loader one reader session keeps across its corpus loads. */
export type CorpusLoader = {
  /**
   * Runs one corpus load. Once it ends, the loader forgets every entry neither it nor a load still
   * running asked for: the documents that were removed, moved, or are now under another key. With
   * a store that writes, it then hands the store the entries of every key that changed.
   */
  readonly load: <T>(run: (load: CorpusLoad) => Promise<T>) => Promise<T>;
  /** The facts of a document the loader returned, the very object and not a copy. */
  readonly factsFor: (document: ReaderDocument) => DocumentFacts;
};

/**
 * The text of each file `entry` was analyzed from, by path, when every one still holds what it
 * held, or `undefined` once one does not. The document's own text is read first, so most edits
 * are found without probing its imports.
 */
async function unchangedTexts(
  entry: Entry,
  path: string,
  probe: (path: string) => Promise<Probe>,
): Promise<ReadonlyMap<string, string> | undefined> {
  const own = await probe(path);
  if (own?.text === undefined || digestOf(own.text) !== entry.digest) return undefined;
  const found = await Promise.all(
    entry.reads.map(async ([read]) => [read, await probe(read)] as const),
  );
  if (
    isDeepStrictEqual(
      found.map(([read, probed]) => readOf(read, probed)),
      entry.reads,
    ) === false
  )
    return undefined;
  return new Map([
    [path, own.text],
    ...found.flatMap(([, probed]) =>
      probed?.text === undefined ? [] : [[probed.real, probed.text] as const],
    ),
  ]);
}

/**
 * A loader for one session.
 * @param options.store - Where entries are kept between sessions: read on the first use of each
 *   key, and written after each load that changed one, when the store writes.
 * @param options.verify - Called with a message for each reused document that a fresh analysis
 *   finds different, or cannot make: the check behind `TACK_READER_VERIFY`. It costs a full
 *   analysis per load.
 */
export function createCorpusLoader(
  options: { store?: CorpusStore; verify?: (message: string) => void } = {},
) {
  const entries = new Map<string, Entry>();
  const facts = new WeakMap<ReaderDocument, DocumentFacts>();
  const running = new Set<Set<string>>();
  /** The keys whose stored entries were read, each once a session. */
  const seeded = new Map<string, Promise<void>>();
  /** The keys whose entries changed since they were last handed to the store. */
  const changed = new Set<string>();

  const idOf = (key: string, path: string) => `${key}\u0000${path}`;

  /**
   * Adds the entries the store keeps under `key`, once a session. Every document of the key waits
   * for it, so no entry of the key exists yet.
   */
  const seed = (key: string) => {
    const known = seeded.get(key);
    if (known !== undefined) return known;
    const reading = (async () => {
      const stored = (await options.store?.read(key)) ?? new Map<string, StoredEntry>();
      stored.forEach((entry, path) => entries.set(idOf(key, path), { ...entry, key, path }));
    })();
    seeded.set(key, reading);
    return reading;
  };

  /** Analyzes a document afresh through the load's probes, recording what it read. */
  async function analyzed(
    key: string,
    path: string,
    analyze: Analyze,
    trees: ParsedTrees,
    probe: (path: string) => Promise<Probe>,
  ): Promise<Entry & { readonly document: ReaderDocument }> {
    const reads = recordedReads(probe);
    const result = await analyze(reads, trees);
    facts.set(result.document, result.facts);
    return {
      key,
      path,
      digest: digestOf(result.source),
      reads: await reads.recorded(),
      facts: result.facts,
      document: result.document,
    };
  }

  /**
   * The document of an entry whose files are unchanged: the one built before, or rebuilt from its
   * facts. Facts that do not rebuild, such as a damaged file's, give `undefined`.
   */
  function documentOf(entry: Entry, texts: ReadonlyMap<string, string>, rebuild: Rebuild) {
    if (entry.document !== undefined) return entry.document;
    try {
      const document = rebuild(entry.facts, texts);
      facts.set(document, entry.facts);
      return document;
    } catch (error) {
      options.verify?.(`${entry.path}: the stored facts did not rebuild: ${String(error)}`);
      return undefined;
    }
  }

  /** Analyzes a reused document again and reports any difference to `verify`. */
  async function verifyReuse(
    verify: (message: string) => void,
    path: string,
    reused: ReaderDocument,
    fresh: () => Promise<Entry & { readonly document: ReaderDocument }>,
  ) {
    try {
      if (isDeepStrictEqual((await fresh()).document, reused) === false)
        verify(`${path}: the reused document differs from a fresh analysis.`);
    } catch (error) {
      verify(`${path}: a fresh analysis of the reused document failed: ${String(error)}`);
    }
  }

  /** The entries of every key, by path, as a store keeps them. */
  const storedEntries = (): StoredEntries => {
    const byKey = new Map<string, Map<string, StoredEntry>>();
    entries.forEach(({ key, path, digest, reads, facts: kept }) => {
      byKey.set(key, (byKey.get(key) ?? new Map()).set(path, { digest, reads, facts: kept }));
    });
    return byKey;
  };

  return {
    load: async (run) => {
      const used = new Set<string>();
      const trees: ParsedTrees = new Map();
      const probe = loadProbes();
      running.add(used);
      try {
        return await run({
          document: async (key, path, analyze, rebuild) => {
            // Asked for before the wait, so a load that ends meanwhile keeps the entry.
            const id = idOf(key, path);
            used.add(id);
            await seed(key);
            const known = entries.get(id);
            const texts =
              known === undefined ? undefined : await unchangedTexts(known, path, probe);
            const reused =
              known === undefined || texts === undefined
                ? undefined
                : documentOf(known, texts, rebuild);
            if (known !== undefined && reused !== undefined) {
              if (known.document === undefined) entries.set(id, { ...known, document: reused });
              if (options.verify !== undefined)
                await verifyReuse(options.verify, path, reused, () =>
                  analyzed(key, path, analyze, new Map(), probeFile),
                );
              return reused;
            }
            const entry = await analyzed(key, path, analyze, trees, probe);
            entries.set(id, entry);
            changed.add(key);
            return entry.document;
          },
        });
      } finally {
        running.delete(used);
        const kept = [used, ...running];
        [...entries]
          .filter(([id]) => kept.some((ids) => ids.has(id)) === false)
          .forEach(([id, entry]) => {
            entries.delete(id);
            changed.add(entry.key);
          });
        if (options.store?.write !== undefined && changed.size > 0) {
          options.store.write(storedEntries(), new Set(changed));
          changed.clear();
        }
      }
    },
    factsFor: (document) => {
      const known = facts.get(document);
      if (known === undefined)
        throw new Error(`${document.path}: the corpus loader did not load this document.`);
      return known;
    },
  } satisfies CorpusLoader;
}
