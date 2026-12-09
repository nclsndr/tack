/**
 * What changed between two boot payloads, so a saved change sends the browser the pages that
 * changed instead of the whole corpus.
 */
import { contentVersion } from "../content-version.ts";
import type { ReaderPage, ReaderProjectCorpus } from "../types.ts";
import type { BootDelta, ReaderBoot } from "./boot.ts";

/** Above this many changed pages, readers fetch the slim corpus instead of a delta. */
export const largeDelta = 50;

/**
 * The session generation a corpus is served under: the session's id, with a digest of what the
 * revision does not cover - each source's reader settings (archive folders, source modules) and
 * the kit sources blocks cite. A change to those alone then still gives the browser a new revision.
 */
export function sessionGeneration(session: string, corpus: ReaderProjectCorpus): string {
  // Each resource's identity and settings only: a load result also holds its pages, whose
  // text the revision covers already, and which would make this digest the size of the corpus.
  const uncovered = JSON.stringify([
    corpus.resources.map(({ resource, settings }) => [resource, settings ?? null]),
    corpus.pages.map((page) => page.blocks.map((block) => block.implementations)),
  ]);
  return `${session}-${contentVersion(uncovered)}`;
}

/**
 * Whether the browser shows two versions of a page the same. Fields are compared directly,
 * cheapest first: a corpus of thousands of pages is compared on every save.
 */
function samePage(before: ReaderPage | undefined, after: ReaderPage): boolean {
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
  const before = new Map(previous.pages.map((page) => [page.path, page]));
  const { pages, ...boot } = next;
  const moved =
    pages.length !== previous.pages.length ||
    pages.some((page, index) => previous.pages[index]?.path !== page.path);
  return {
    since: previous.revision,
    revision: next.revision,
    boot,
    ...(moved === true ? { order: pages.map((page) => page.path) } : {}),
    pages: pages.filter((page) => samePage(before.get(page.path), page) === false),
  };
}

/**
 * Applies a delta to the boot it was computed from.
 * @returns The next boot, or `undefined` when `boot` is not at the delta's `since` revision and the
 * whole corpus must be fetched instead.
 */
export function applyDelta(boot: ReaderBoot, delta: BootDelta): ReaderBoot | undefined {
  if (boot.revision !== delta.since) return undefined;
  const byPath = new Map(boot.pages.map((page) => [page.path, page]));
  // Without an order, the delta only replaces pages the boot holds, in their places.
  if (delta.order === undefined && delta.pages.some((item) => byPath.has(item.path) === false))
    return undefined;
  delta.pages.forEach((page) => byPath.set(page.path, page));
  const order = delta.order ?? boot.pages.map((page) => page.path);
  const pages = order.flatMap((path) => byPath.get(path) ?? []);
  if (pages.length !== order.length) return undefined;
  return { ...delta.boot, pages };
}
