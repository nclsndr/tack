/**
 * The facts of an analyzed page: what only its analysis can tell, which the reader cache keeps.
 * Everything else a `ReaderPage` holds is rebuilt from the texts of the files it was cut from and
 * from where the page sits, so a page rebuilt from its facts equals the analyzed one.
 */
import { Struct } from "effect";
import { pageRoute } from "../model/page-route.ts";
import { blockId, physicalSlice } from "../source-lines.ts";
import type { ComponentFinding } from "../authoring/check.ts";
import type { MetadataFinding } from "../authoring/frontmatter.ts";
import type { IconFinding } from "../icons/usage.ts";
import type { ModuleImport } from "../import-check.ts";
import type { ReaderPage, ReaderPageResource, SourceBlock } from "../types.ts";

/** The page fields a rebuild derives: from the texts, from where it sits, or from other facts. */
const rebuilt = [
  "id",
  "path",
  "relativePath",
  "route",
  "searchText",
  "source",
  "resource",
] as const satisfies ReadonlyArray<keyof ReaderPage>;

/** The block fields a rebuild derives from the block's source reference and its file's text. */
const rebuiltOfBlock = ["id", "raw"] as const satisfies ReadonlyArray<keyof SourceBlock>;

/** One block's facts. */
type BlockFacts = Omit<SourceBlock, (typeof rebuiltOfBlock)[number]> & {
  /**
   * Set on the blocks of the page's own file: the length of the block's readable text before
   * what its imports add. The page's search text holds that part once more.
   */
  readonly ownReadable?: number;
};

/**
 * What serving a page needs from its parse beyond the page itself, so serving it parses
 * nothing again.
 */
export type ServedFacts = {
  /** The URL of each link and link definition of the page's own text, in order. */
  readonly links: readonly string[];
  /** The name of each `<Icon>` of the page, in order, valid or not. */
  readonly icons: readonly string[];
  /** The page's findings the reader shows as issues. */
  readonly checks: {
    readonly icons: readonly IconFinding[];
    readonly components: readonly ComponentFinding[];
    readonly metadata: readonly MetadataFinding[];
  };
};

/** The fields of `ServedFacts`, which a page leaves out. */
const served = ["links", "icons", "checks"] as const satisfies ReadonlyArray<keyof ServedFacts>;

/**
 * One page's facts: every field of `ReaderPage` but those a rebuild derives, and what
 * serving it needs.
 */
export type PageFacts = Omit<ReaderPage, (typeof rebuilt)[number] | "blocks"> &
  ServedFacts & {
    readonly blocks: readonly BlockFacts[];
    /**
     * Each module and package the page and its fragments import, which every load checks again.
     * The page's own `imports` name only what its text says, unresolved.
     */
    readonly moduleImports: readonly ModuleImport[];
  };

/** Where a page sits: its absolute path, its path within its resource, and the resource. */
export type PagePlace = {
  readonly path: string;
  readonly relativePath: string;
  readonly resource: ReaderPageResource;
};

/**
 * The facts of an analyzed page.
 * @param ownReadable - For each block of the page's own file, in order, the length of its
 *   readable text before what its imports add. The blocks after them are its fragments'.
 */
export const factsOf = (
  page: ReaderPage,
  ownReadable: readonly number[],
  servedFacts: ServedFacts,
  moduleImports: readonly ModuleImport[],
): PageFacts => ({
  ...Struct.omit(page, [...rebuilt, "blocks"]),
  ...servedFacts,
  moduleImports,
  blocks: page.blocks.map((block, index) => ({
    ...Struct.omit(block, rebuiltOfBlock),
    ...(index < ownReadable.length ? { ownReadable: ownReadable[index] } : {}),
  })),
});

/**
 * The page its facts describe.
 * @param texts - The text of each file a block was cut from, by the path its source names: the
 *   page's own file and each fragment it includes.
 */
export function rebuildPage(
  facts: PageFacts,
  texts: ReadonlyMap<string, string>,
  place: PagePlace,
): ReaderPage {
  const textOf = (path: string) => {
    const text = texts.get(path);
    if (text === undefined) throw new Error(`${place.path}: no text of ${path} to rebuild from.`);
    return text;
  };
  const own = facts.blocks.flatMap((block) =>
    block.ownReadable === undefined ? [] : [{ ...block, ownReadable: block.ownReadable }],
  );
  return {
    ...Struct.omit(facts, [...served, "moduleImports", "blocks"]),
    id: place.path,
    path: place.path,
    relativePath: place.relativePath,
    route: pageRoute(place.resource, place.relativePath),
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
