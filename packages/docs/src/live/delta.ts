/**
 * What changed between two boot payloads, so a saved change sends the browser the documents that
 * changed instead of the whole corpus.
 */
import type { ReaderBoot } from "../runtime.tsx";
import type { ReaderDocument, ReaderProjectCorpus } from "../types.ts";

/** Above this many changed documents, readers fetch the slim corpus instead of a delta. */
export const largeDelta = 50;

/**
 * The generation a corpus is served under: the session's, with a digest of what the revision does
 * not cover - each source's settings (archive folders, modules) and the kit sources blocks cite.
 * A change to those alone then still gives the browser a new revision.
 */
export function settingsGeneration(session: string, corpus: ReaderProjectCorpus): string {
  const settings = JSON.stringify([
    corpus.resources,
    corpus.documents.map((document) => document.blocks.map((block) => block.implementations)),
  ]);
  // FNV-1a: this module also runs in the browser, without `node:crypto`.
  let hash = 0x811c9dc5;
  for (let index = 0; index < settings.length; index += 1) {
    hash = Math.imul(hash ^ settings.charCodeAt(index), 0x01000193);
  }
  return `${session}-${(hash >>> 0).toString(16)}`;
}

/**
 * The change from the boot at revision `since` to the boot at `revision`: every field but the
 * documents, the order of the documents by path, and the documents that are new or changed.
 */
export type BootDelta = {
  readonly since: string;
  readonly revision: string;
  readonly boot: Omit<ReaderBoot, "documents">;
  readonly order: readonly string[];
  readonly documents: readonly ReaderDocument[];
};

/**
 * Whether the browser shows two versions of a document the same. Fields are compared directly,
 * cheapest first: a corpus of thousands of documents is compared on every save.
 */
function sameDocument(before: ReaderDocument | undefined, after: ReaderDocument): boolean {
  return (
    before !== undefined &&
    before.route === after.route &&
    before.title === after.title &&
    before.source === after.source &&
    before.blocks.length === after.blocks.length &&
    before.blocks.every((block, index) => {
      const next = after.blocks[index];
      return (
        next !== undefined &&
        block.version === next.version &&
        block.id === next.id &&
        JSON.stringify(block.implementations) === JSON.stringify(next.implementations) &&
        // Lines of a cited fragment can move while its content stays: copy cites the lines.
        JSON.stringify(block.contributors) === JSON.stringify(next.contributors)
      );
    }) &&
    JSON.stringify(before.metadata) === JSON.stringify(after.metadata) &&
    JSON.stringify(before.resource) === JSON.stringify(after.resource)
  );
}

/** The delta from `previous` to `next`. */
export function bootDelta(previous: ReaderBoot, next: ReaderBoot): BootDelta {
  const before = new Map(previous.documents.map((document) => [document.path, document]));
  const { documents, ...boot } = next;
  return {
    since: previous.revision,
    revision: next.revision,
    boot,
    order: documents.map((document) => document.path),
    documents: documents.filter(
      (document) => sameDocument(before.get(document.path), document) === false,
    ),
  };
}

/**
 * Applies a delta to the boot it was computed from.
 * @returns The next boot, or `undefined` when `boot` is not at the delta's `since` revision and the
 * whole corpus must be fetched instead.
 */
export function applyDelta(boot: ReaderBoot, delta: BootDelta): ReaderBoot | undefined {
  if (boot.revision !== delta.since) return undefined;
  const byPath = new Map(boot.documents.map((document) => [document.path, document]));
  delta.documents.forEach((document) => byPath.set(document.path, document));
  const documents = delta.order.flatMap((path) => byPath.get(path) ?? []);
  if (documents.length !== delta.order.length) return undefined;
  return { ...delta.boot, documents };
}
