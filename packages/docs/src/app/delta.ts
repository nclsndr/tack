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
 * documents, the documents that are new or changed, and the order of the documents by path when
 * it changed. A save of one document leaves the order out, so the event does not carry the path of
 * every document.
 */
export type BootDelta = {
  readonly since: string;
  readonly revision: string;
  readonly boot: Omit<ReaderBoot, "documents">;
  readonly order?: readonly string[];
  readonly documents: readonly ReaderDocument[];
};

/** Whether a decoded event has the shape of a boot delta, as `bootDelta` builds it. */
export function isDelta(value: unknown): value is BootDelta {
  return (
    typeof value === "object" &&
    value !== null &&
    "since" in value &&
    typeof value.since === "string" &&
    "revision" in value &&
    typeof value.revision === "string" &&
    ("order" in value === false || Array.isArray(value.order)) &&
    "documents" in value &&
    Array.isArray(value.documents) &&
    "boot" in value &&
    typeof value.boot === "object" &&
    value.boot !== null
  );
}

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
  const moved =
    documents.length !== previous.documents.length ||
    documents.some((document, index) => previous.documents[index]?.path !== document.path);
  return {
    since: previous.revision,
    revision: next.revision,
    boot,
    ...(moved === true ? { order: documents.map((document) => document.path) } : {}),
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
  // Without an order, the delta only replaces documents the boot holds, in their places.
  if (delta.order === undefined && delta.documents.some((item) => byPath.has(item.path) === false))
    return undefined;
  delta.documents.forEach((document) => byPath.set(document.path, document));
  const order = delta.order ?? boot.documents.map((document) => document.path);
  const documents = order.flatMap((path) => byPath.get(path) ?? []);
  if (documents.length !== order.length) return undefined;
  return { ...delta.boot, documents };
}
