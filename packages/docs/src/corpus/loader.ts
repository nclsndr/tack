/**
 * The corpus loader: keeps each analyzed document with what it was analyzed from, and reuses it
 * while every file its analysis read is unchanged. Which files are documents is still decided by
 * the walk on every load; a stale entry costs one analysis and is never served.
 */
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import type { ParsedTrees } from "../parsed-source.ts";
import type { ReaderDocument } from "../types.ts";
import type { DocumentFacts } from "./facts.ts";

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

/** One path an analysis probed, the file it resolved to, and that file's digest, `null` for none. */
type Read = readonly [probe: string, real: string | null, digest: string | null];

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

/** A document kept with what it was analyzed from. */
type Entry = {
  /** The digest of the document's own text. */
  readonly digest: string | null;
  readonly reads: readonly Read[];
  readonly document: ReaderDocument;
};

/** One corpus load through a loader. */
export type CorpusLoad = {
  /**
   * The document at `path`, reused when the document and every file its analysis read are unchanged,
   * analyzed otherwise.
   * @param key - Everything beyond the files that the analysis depends on, such as the resource
   *   and its metadata vocabulary: an entry is kept under its key and found only under the same one.
   */
  readonly document: (key: string, path: string, analyze: Analyze) => Promise<ReaderDocument>;
};

/** A loader one reader session keeps across its corpus loads. */
export type CorpusLoader = {
  /**
   * Runs one corpus load. Once it ends, the loader forgets every entry neither it nor a load still
   * running asked for: the documents that were removed, moved, or are now under another key.
   */
  readonly load: <T>(run: (load: CorpusLoad) => Promise<T>) => Promise<T>;
  /** The facts of a document the loader returned, the very object and not a copy. */
  readonly factsFor: (document: ReaderDocument) => DocumentFacts;
};

/**
 * Whether every file `entry` was analyzed from still holds what it held. The document's own text
 * is read first, so most edits are found without probing its imports.
 */
async function unchanged(
  entry: Entry,
  path: string,
  probe: (path: string) => Promise<Probe>,
): Promise<boolean> {
  if (digestOf((await probe(path))?.text) !== entry.digest) return false;
  const now = await Promise.all(entry.reads.map(async ([read]) => readOf(read, await probe(read))));
  return isDeepStrictEqual(now, entry.reads);
}

/**
 * A loader for one session.
 * @param options.verify - Called with a message for each reused document that a fresh analysis
 *   finds different, or cannot make: the check behind `TACK_READER_VERIFY`. It costs a full
 *   analysis per load.
 */
export function createCorpusLoader(options: { verify?: (message: string) => void } = {}) {
  const entries = new Map<string, Entry>();
  const facts = new WeakMap<ReaderDocument, DocumentFacts>();
  const running = new Set<Set<string>>();

  /** Analyzes a document afresh through the load's probes, recording what it read. */
  async function analyzed(
    analyze: Analyze,
    trees: ParsedTrees,
    probe: (path: string) => Promise<Probe>,
  ) {
    const reads = recordedReads(probe);
    const result = await analyze(reads, trees);
    facts.set(result.document, result.facts);
    return {
      digest: digestOf(result.source),
      reads: await reads.recorded(),
      document: result.document,
    } satisfies Entry;
  }

  /** Analyzes a reused document again and reports any difference to `verify`. */
  async function verifyReuse(
    verify: (message: string) => void,
    path: string,
    known: Entry,
    fresh: () => Promise<Entry>,
  ) {
    try {
      if (isDeepStrictEqual((await fresh()).document, known.document) === false)
        verify(`${path}: the reused document differs from a fresh analysis.`);
    } catch (error) {
      verify(`${path}: a fresh analysis of the reused document failed: ${String(error)}`);
    }
  }

  return {
    load: async (run) => {
      const used = new Set<string>();
      const trees: ParsedTrees = new Map();
      const probe = loadProbes();
      running.add(used);
      try {
        return await run({
          document: async (key, path, analyze) => {
            const id = `${key}\u0000${path}`;
            used.add(id);
            const known = entries.get(id);
            if (known !== undefined && (await unchanged(known, path, probe)) === true) {
              if (options.verify !== undefined)
                await verifyReuse(options.verify, path, known, () =>
                  analyzed(analyze, new Map(), probeFile),
                );
              return known.document;
            }
            const entry = await analyzed(analyze, trees, probe);
            entries.set(id, entry);
            return entry.document;
          },
        });
      } finally {
        running.delete(used);
        const kept = [used, ...running];
        [...entries.keys()]
          .filter((id) => kept.some((ids) => ids.has(id)) === false)
          .forEach((id) => entries.delete(id));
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
