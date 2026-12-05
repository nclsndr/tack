/**
 * What changed between two boot payloads, so a saved change sends the browser the documents that
 * changed instead of the whole corpus.
 */
import type { ReaderBoot } from "../runtime.tsx";
import { pageVersion } from "../source-version.ts";
import type { ReaderDocument } from "../types.ts";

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

/** What the browser shows of a document: a change to any of it sends the document again. */
function documentKey(document: ReaderDocument): string {
  return JSON.stringify([
    document.route,
    document.title,
    document.metadata,
    document.resource,
    pageVersion(document),
    // Kit sources a block cites change without the page or its blocks' versions changing.
    document.blocks.map((block) => block.implementations ?? []),
  ]);
}

/** The delta from `previous` to `next`. */
export function bootDelta(previous: ReaderBoot, next: ReaderBoot): BootDelta {
  const before = new Map(
    previous.documents.map((document) => [document.path, documentKey(document)]),
  );
  const { documents, ...boot } = next;
  return {
    since: previous.revision,
    revision: next.revision,
    boot,
    order: documents.map((document) => document.path),
    documents: documents.filter((document) => before.get(document.path) !== documentKey(document)),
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
