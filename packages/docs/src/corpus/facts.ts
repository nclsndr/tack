/**
 * The facts of an analyzed document: what only its analysis can tell, which the reader cache keeps.
 * Everything else a `ReaderDocument` holds is rebuilt from the texts of the files it was cut from and
 * from where the document sits, so a document rebuilt from its facts equals the analyzed one.
 */
import { Struct } from "effect";
import { documentRoute } from "../model/document-route.ts";
import { blockId, physicalSlice } from "../source-lines.ts";
import type { ComponentFinding } from "../authoring/check.ts";
import type { IconFinding } from "../icons/usage.ts";
import type { ReaderDocument, ReaderDocumentResource, SourceBlock } from "../types.ts";

/** The document fields a rebuild derives: from the texts, from where it sits, or from other facts. */
const rebuilt = [
  "id",
  "path",
  "relativePath",
  "route",
  "searchText",
  "source",
  "resource",
] as const satisfies ReadonlyArray<keyof ReaderDocument>;

/** The block fields a rebuild derives from the block's source reference and its file's text. */
const rebuiltOfBlock = ["id", "raw"] as const satisfies ReadonlyArray<keyof SourceBlock>;

/** One block's facts. */
type BlockFacts = Omit<SourceBlock, (typeof rebuiltOfBlock)[number]> & {
  /**
   * Set on the blocks of the document's own file: the length of the block's readable text before
   * what its imports add. The document's search text holds that part once more.
   */
  readonly ownReadable?: number;
};

/**
 * What serving a document needs from its parse beyond the document itself, so serving it parses
 * nothing again.
 */
export type ServedFacts = {
  /** The URL of each link and link definition of the document's own text, in order. */
  readonly links: readonly string[];
  /** The name of each `<Icon>` of the document, in order, valid or not. */
  readonly icons: readonly string[];
  /** The document's findings the reader shows as issues. */
  readonly checks: {
    readonly icons: readonly IconFinding[];
    readonly components: readonly ComponentFinding[];
  };
};

/** The fields of `ServedFacts`, which a document leaves out. */
const served = ["links", "icons", "checks"] as const satisfies ReadonlyArray<keyof ServedFacts>;

/**
 * One document's facts: every field of `ReaderDocument` but those a rebuild derives, and what
 * serving it needs.
 */
export type DocumentFacts = Omit<ReaderDocument, (typeof rebuilt)[number] | "blocks"> &
  ServedFacts & { readonly blocks: readonly BlockFacts[] };

/** Where a document sits: its absolute path, its path within its resource, and the resource. */
export type DocumentPlace = {
  readonly path: string;
  readonly relativePath: string;
  readonly resource: ReaderDocumentResource;
};

/**
 * The facts of an analyzed document.
 * @param ownReadable - For each block of the document's own file, in order, the length of its
 *   readable text before what its imports add. The blocks after them are its fragments'.
 */
export const factsOf = (
  document: ReaderDocument,
  ownReadable: readonly number[],
  servedFacts: ServedFacts,
): DocumentFacts => ({
  ...Struct.omit(document, [...rebuilt, "blocks"]),
  ...servedFacts,
  blocks: document.blocks.map((block, index) => ({
    ...Struct.omit(block, rebuiltOfBlock),
    ...(index < ownReadable.length ? { ownReadable: ownReadable[index] } : {}),
  })),
});

/**
 * The document its facts describe.
 * @param texts - The text of each file a block was cut from, by the path its source names: the
 *   document's own file and each fragment it includes.
 */
export function rebuildDocument(
  facts: DocumentFacts,
  texts: ReadonlyMap<string, string>,
  place: DocumentPlace,
): ReaderDocument {
  const textOf = (path: string) => {
    const text = texts.get(path);
    if (text === undefined) throw new Error(`${place.path}: no text of ${path} to rebuild from.`);
    return text;
  };
  const own = facts.blocks.flatMap((block) =>
    block.ownReadable === undefined ? [] : [{ ...block, ownReadable: block.ownReadable }],
  );
  return {
    ...Struct.omit(facts, [...served, "blocks"]),
    id: place.path,
    path: place.path,
    relativePath: place.relativePath,
    route: documentRoute(place.resource, place.relativePath),
    blocks: facts.blocks.map((block) => ({
      ...Struct.omit(block, ["ownReadable"]),
      id: blockId(block.source),
      raw: physicalSlice(textOf(block.source.path), block.source),
    })),
    searchText: [
      [
        facts.title,
        facts.metadata.type ?? "",
        facts.metadata.status ?? "",
        ...facts.metadata.tags,
        ...own.map((block) => block.readable.slice(0, block.ownReadable)),
      ].join("\n"),
      own.map((block) => block.readable).join("\n"),
    ].join("\n"),
    source: textOf(place.path),
    resource: place.resource,
  };
}
