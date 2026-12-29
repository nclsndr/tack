import { readFile, readdir } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import type { Root, RootContent } from "mdast";
import type { MdxJsxFlowElement } from "mdast-util-mdx-jsx";
import { checkDocumentComponents } from "./authoring/check.ts";
import { readFrontmatter } from "./authoring/frontmatter.ts";
import { outsideSource, ReaderConfigurationError } from "./config.ts";
import { factsOf, rebuildPage, type PagePlace, type ServedFacts } from "./corpus/facts.ts";
import {
  createCorpusLoader,
  directReads,
  type AnalysisReads,
  type CorpusLoad,
} from "./corpus/loader.ts";
import { errorText } from "./error-text.ts";
import { globMatcher } from "./host.ts";
import {
  allInOrder,
  createImportCheck,
  PageImportError,
  unusableImport,
  type ModuleImport,
} from "./import-check.ts";
import { checkDocumentIcons, documentIconUses } from "./icons/usage.ts";
import { documentQuestions } from "./authoring/questions.ts";
import { pageRoute } from "./model/page-route.ts";
import { blockId, physicalSlice } from "./source-lines.ts";
import { contentVersion } from "./content-version.ts";
import { authoredTree, type ParsedTrees } from "./parsed-source.ts";
import { readerFile } from "./reader-files.ts";
import { docsWalkSkips, marksSourceEdge } from "@tackup/definitions/source-edges";
import { treeFences } from "./figures/tree-fences.ts";
import type {
  CopyInput,
  PageImport,
  PageMetadata,
  ReaderSettings,
  ReaderPage,
  ReaderPageResource,
  SourceBlock,
  SourceReference,
} from "./types.ts";

const blockTypes = [
  "blockquote",
  "code",
  "heading",
  "html",
  "list",
  "mdxFlowExpression",
  "mdxJsxFlowElement",
  "paragraph",
  "table",
  "thematicBreak",
  "footnoteDefinition",
] satisfies MdxJsxFlowElement["children"][number]["type"][];

function isWrappedBlock(node: RootContent): node is MdxJsxFlowElement["children"][number] {
  return blockTypes.some((type) => type === node.type);
}

function sourceReference(path: string, node: RootContent): SourceReference {
  if (node.position === undefined)
    throw new ReaderConfigurationError(`${path}: authored block has no physical source position.`);
  return { path, startLine: node.position.start.line, endLine: node.position.end.line };
}

function contributingVersion(raw: string, contents: string[]) {
  return contentVersion(contents.length === 0 ? raw : [raw, ...contents].join("\u0000"));
}

function literalText(text: string) {
  return [
    ...text.matchAll(
      /(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|`((?:\\.|[^`\\])*)`|(?<![\w$])(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(?![\w$]))/g,
    ),
  ]
    .map((match) =>
      (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "")
        .replace(/\\n/g, "\n")
        .replace(/\\(["'`\\])/g, "$1"),
    )
    .join("\n");
}

function readableNode(node: RootContent): string {
  if (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") {
    const attributes = node.attributes.flatMap((attribute) => {
      if (
        attribute.type !== "mdxJsxAttribute" ||
        attribute.value === null ||
        attribute.value === undefined
      )
        return [];
      return typeof attribute.value === "string"
        ? [attribute.value]
        : [literalText(attribute.value.value)];
    });
    return [...attributes, ...node.children.map((child) => readableNode(child))].join(" ").trim();
  }
  if (node.type === "mdxFlowExpression" || node.type === "mdxTextExpression")
    return literalText(node.value);
  if ("children" in node)
    return node.children
      .map((child) => readableNode(child))
      .join(node.type === "paragraph" || node.type === "heading" ? "" : "\n")
      .trim();
  if ("value" in node) return node.value;
  if (node.type === "image") return node.alt ?? "";
  return "";
}

/** Every module a document's own text loads: its imports, those for side effects too, and re-exports. */
function pageImports(path: string, tree: Root): PageImport[] {
  return tree.children.flatMap((node) => {
    if (node.type !== "mdxjsEsm") return [];
    return (
      node.data?.estree?.body.flatMap((declaration) => {
        if (
          (declaration.type !== "ImportDeclaration" &&
            declaration.type !== "ExportNamedDeclaration" &&
            declaration.type !== "ExportAllDeclaration") ||
          typeof declaration.source?.value !== "string"
        )
          return [];
        const { startLine, endLine } = sourceReference(path, node);
        return [
          {
            specifier: declaration.source.value,
            identifiers:
              declaration.type === "ImportDeclaration"
                ? declaration.specifiers.map((specifier) => specifier.local.name)
                : [],
            source: {
              path,
              startLine: declaration.loc?.start.line ?? startLine,
              endLine: declaration.loc?.end.line ?? endLine,
            },
          },
        ];
      }) ?? []
    );
  });
}

function parsedBlocks(path: string, text: string, tree: Root): SourceBlock[] {
  const declarations = tree.children.flatMap((node) =>
    node.type !== "mdxjsEsm"
      ? []
      : [...node.value.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)].map((match) => ({
          identifier: match[1] ?? "",
          source: { ...sourceReference(path, node), kind: "data" as const },
          readable: literalText(node.value),
        })),
  );
  return tree.children
    .filter((node) => isWrappedBlock(node) === true)
    .map((node) => {
      const source = sourceReference(path, node);
      const raw = physicalSlice(text, source);
      const block = {
        id: blockId(source),
        kind: node.type,
        readable: readableNode(node),
        raw,
        version: contentVersion(raw),
        source,
        contributors: [],
      };
      const data = declarations.filter(
        (declaration) => usedAsData(block, declaration.identifier) === true,
      );
      return {
        ...block,
        version: contributingVersion(
          raw,
          data.map((entry) => physicalSlice(text, entry.source)),
        ),
        readable: [block.readable, ...data.map((entry) => entry.readable)]
          .filter((part) => part.length > 0)
          .join("\n"),
        contributors: data.map((entry) => entry.source),
      };
    });
}

type ParsedSource = { tree: Root; blocks: SourceBlock[]; imports: PageImport[] };

/**
 * What one analysis reads with: the source root its imports must stay in, how it reads them, and the
 * trees of its load, or of one page compile.
 */
type AnalysisContext = {
  readonly sourceRoot: string;
  readonly reads: AnalysisReads;
  readonly trees: ParsedTrees;
};

/** The blocks and imports read from each shared tree, so a tree parsed once is analyzed once. */
const analyses = new WeakMap<Root, ParsedSource>();

function analyzedSource(path: string, text: string, trees?: ParsedTrees): ParsedSource {
  const tree = authoredTree(path, text, trees);
  const known = analyses.get(tree);
  if (known !== undefined) return known;
  const parsed = {
    tree,
    blocks: parsedBlocks(path, text, tree),
    imports: pageImports(path, tree),
  };
  analyses.set(tree, parsed);
  return parsed;
}

/**
 * Parses one document. With a load's trees, it reuses the result for a path and text the
 * load parsed before: analysis and contributor resolution of the same saved document share one
 * parse.
 */
function parseSource(path: string, text: string, trees?: ParsedTrees): ParsedSource {
  try {
    return analyzedSource(path, text, trees);
  } catch (error) {
    throw new ReaderConfigurationError(
      // Coverage skip: remark throws Error objects; retain a defensive fallback for foreign throws.
      /* v8 ignore next -- @preserve */
      `${path}: cannot parse authored MDX: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Analyzes a saved Markdown document into its page, using physical authored-source positions, including frontmatter. */
export function analyzePage(
  path: string,
  text: string,
  trees: ParsedTrees = new Map(),
): ReaderPage {
  const absolute = resolve(path);
  const parsed = parseSource(absolute, text, trees);
  const { title: named, tags, ...metadata } = readFrontmatter(text, absolute, trees).fields;
  const firstHeading = parsed.tree.children.find((node) => node.type === "heading");
  const title = named ?? (firstHeading === undefined ? "" : readableNode(firstHeading).trim());
  const normalized: PageMetadata = {
    title: title.length === 0 ? basename(absolute, extname(absolute)) : title,
    ...metadata,
    tags: [...tags],
  };
  return {
    id: absolute,
    path: absolute,
    relativePath: basename(absolute),
    route: `/${basename(absolute, extname(absolute))}`,
    title: normalized.title,
    metadata: normalized,
    blocks: parsed.blocks,
    imports: parsed.imports,
    questions: documentQuestions(text, absolute, trees),
    searchText: [
      normalized.title,
      normalized.type ?? "",
      normalized.status ?? "",
      ...normalized.tags,
      ...parsed.blocks.map((block) => block.readable),
    ].join("\n"),
    source: text,
  };
}

function pageLink(url: string, path: string, routes: ReadonlyMap<string, string>): string {
  if (url === "" || /^(?:[a-z][a-z\d+.-]*:|[/?#])/i.test(url) === true) return url;
  const suffixAt = url.search(/[?#]/);
  const pathname = suffixAt === -1 ? url : url.slice(0, suffixAt);
  const suffix = suffixAt === -1 ? "" : url.slice(suffixAt);
  try {
    const target = resolve(dirname(path), decodeURIComponent(pathname));
    const route = routes.get(target);
    return route === undefined ? url : `${route}${suffix}`;
  } catch {
    return url;
  }
}

/** The URL of each link and link definition of a tree, in page order. */
function authoredLinks(tree: Root): string[] {
  const urls: string[] = [];
  const visit = (node: Root | RootContent) => {
    if (node.type === "link" || node.type === "definition") urls.push(node.url);
    if ("children" in node) node.children.forEach(visit);
  };
  visit(tree);
  return urls;
}

/**
 * What each link of a page resolves to against the routes, in page order: what
 * {@link remarkSourceBlocks} writes into the compiled page. A reader that keeps compiled pages
 * compiles a page again when this changes, for example once the page a link names is added.
 * @param links - The page's authored link URLs, as its facts keep them.
 */
export function linkTargets(
  path: string,
  links: readonly string[],
  routes: ReadonlyMap<string, string>,
): string[] {
  return links.map((url) => pageLink(url, path, routes));
}

function resolvePageLinks(
  node: Root | RootContent,
  path: string,
  routes: ReadonlyMap<string, string>,
) {
  if (node.type === "link" || node.type === "definition") {
    node.url = pageLink(node.url, path, routes);
  }
  if ("children" in node) {
    node.children.forEach((child) => resolvePageLinks(child, path, routes));
  }
}

/** Wraps physical source blocks and resolves links between documents against the declared corpus routes. */
export function remarkSourceBlocks(
  options: {
    sourceRoot?: string | ((path: string) => string);
    pages?: readonly Pick<ReaderPage, "path" | "route">[];
  } = {},
) {
  const routes = new Map((options.pages ?? []).map((page) => [resolve(page.path), page.route]));
  return async (tree: Root, file: { path: string; value?: string | Uint8Array }) => {
    const path = resolve(file.path);
    const contents = await readFile(path, "utf8").catch(() =>
      typeof file.value === "string"
        ? file.value
        : file.value === undefined
          ? ""
          : new TextDecoder().decode(file.value),
    );
    const root =
      options.sourceRoot === undefined
        ? dirname(path)
        : typeof options.sourceRoot === "string"
          ? options.sourceRoot
          : options.sourceRoot(path);
    const analyzed = await contributorsFor(path, contents, new Set([path]), {
      sourceRoot: root,
      reads: directReads,
      // One parse of each file this compile reaches.
      trees: new Map(),
    });
    resolvePageLinks(tree, path, routes);
    treeFences(tree);
    const occurrences = new Map<string, number>();
    tree.children = tree.children.map((node) => {
      if (isWrappedBlock(node) === false) return node;
      const reference = sourceReference(path, node);
      const version =
        analyzed.blocks.find((block) => block.id === blockId(reference))?.version ??
        contentVersion(physicalSlice(contents, reference));
      const occurrence = occurrences.get(version) ?? 0;
      occurrences.set(version, occurrence + 1);
      const id = blockId(reference);
      const attributes = {
        // A key from the block's contents, not its lines: when lines are inserted above a block,
        // a new version of the page keeps the block's DOM node, so the reader does not jump.
        key: `${version}:${occurrence}`,
        id,
        file: path,
        version,
        "data-source-id": id,
        "data-source-file": path,
      };
      return {
        type: "mdxJsxFlowElement",
        name: "SourceBlock",
        attributes: Object.entries(attributes).map(([name, value]) => ({
          type: "mdxJsxAttribute",
          name,
          value,
        })),
        children: [node],
      } satisfies MdxJsxFlowElement;
    });
  };
}

/**
 * Lists regular files below a directory; a directory that does not exist yet holds none. The walk
 * passes over the entries a docs walk skips and never enters a folder below `root` that is another
 * source, as `tack source check` does.
 */
async function filesUnder(directory: string, root = directory): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  });
  if (directory !== root && marksSourceEdge(entries.map((entry) => entry.name)) === true) return [];
  return (
    await Promise.all(
      entries
        .filter((entry) => docsWalkSkips(entry.name) === false)
        .map(async (entry) => {
          const path = resolve(directory, entry.name);
          if (entry.isDirectory() === true) return filesUnder(path, root);
          return entry.isFile() === true ? [path] : [];
        }),
    )
  ).flat();
}

function wholeFile(
  path: string,
  source: string,
  kind: "data" | "fragment" | "implementation",
): SourceReference {
  return {
    path,
    startLine: 1,
    endLine: Math.max(1, source.replace(/\r?\n$/, "").split(/\r?\n/).length),
    kind,
  };
}

/**
 * The file an import of a page names, read through `reads`: each path it may resolve to is
 * probed in turn, and the first that exists inside the source root and can be read is the import.
 * It fails with the reason alone: the caller knows which document or module holds the import.
 */
async function localImport(
  path: string,
  specifier: string,
  sourceRoot: string,
  reads: AnalysisReads,
) {
  if (specifier === "@tackup/docs") {
    const implementation = readerFile("visuals.tsx");
    const found = await reads.probe(implementation);
    // Coverage skip: the reader's own component module ships with it.
    /* v8 ignore next -- @preserve */
    if (found?.text === undefined) throw new Error(`Cannot read ${implementation}.`);
    return { path: implementation, source: found.text, implementationOnly: true };
  }
  if (specifier.startsWith(".") === false) return undefined;
  const candidate = resolve(dirname(path), specifier);
  const possibilities =
    extname(candidate) === ""
      ? [
          candidate,
          ...[".ts", ".tsx", ".js", ".jsx", ".json", ".mdx"].map(
            (extension) => `${candidate}${extension}`,
          ),
          ...[".ts", ".tsx", ".js", ".jsx", ".json", ".mdx"].map((extension) =>
            resolve(candidate, `index${extension}`),
          ),
        ]
      : [candidate];
  for (const possibility of possibilities) {
    const found = await reads.probe(possibility);
    if (found === undefined) continue;
    const difference = relative(sourceRoot, found.real);
    if (
      difference === ".." ||
      difference.startsWith(`..${sep}`) === true ||
      isAbsolute(difference) === true
    ) {
      throw new ReaderConfigurationError(outsideSource(`imported source ${specifier}`));
    }
    if (found.text !== undefined)
      return { path: found.real, source: found.text, implementationOnly: false };
  }
  throw new ReaderConfigurationError(
    `imported source ${specifier} cannot be read. Install dependencies explicitly or fix the relative import.`,
  );
}

function usedAsData(block: SourceBlock, identifier: string) {
  const occurrences = [
    ...block.raw.matchAll(new RegExp(`\\b${identifier.replace(/[$]/g, "\\$")}\\b`, "g")),
  ];
  return occurrences.some((match) => {
    const prefix = block.raw.slice(0, match.index);
    return /<\/?\s*$/.test(prefix) === false;
  });
}

type DataSource = { path: string; source: string };

function customReadable(path: string, source: string) {
  const match =
    /^[ \t]*export[ \t]+const[ \t]+readerReadable[ \t]*=[ \t]*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)[ \t]*;?[ \t]*$/m.exec(
      source,
    );
  if (match === null) return undefined;
  const literal = match[1] ?? "";
  // Template interpolation is generated content, so it needs an authored literal export instead.
  if (literal.startsWith("`") === true && literal.includes("${") === true) return undefined;
  const startLine = source.slice(0, match.index).split(/\r?\n/).length;
  return {
    readable: literalText(literal),
    raw: match[0],
    source: {
      path,
      startLine,
      endLine: startLine + match[0].split(/\r?\n/).length - 1,
      kind: "data" as const,
    },
  };
}

async function dataSources(
  imported: DataSource,
  seen: Set<string>,
  context: AnalysisContext,
): Promise<DataSource[]> {
  if (seen.has(imported.path) === true) return [];
  const visited = new Set([...seen, imported.path]);
  const specifiers = [
    ...imported.source.matchAll(
      /\b(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?|[\w$]+(?:\s*,\s*(?:\{[^}]*\}|\*\s+as\s+[\w$]+))?)\s+from\s*["']([^"']+)["']/g,
    ),
  ].map((match) => match[1] ?? "");
  const dependencies = await allInOrder(
    specifiers.map(async (specifier) => {
      const source = await localImport(
        imported.path,
        specifier,
        context.sourceRoot,
        context.reads,
      ).catch((error: unknown) => {
        throw new ReaderConfigurationError(`${imported.path}: ${errorText(error)}`);
      });
      return source === undefined || source.implementationOnly === true
        ? []
        : dataSources(source, visited, context);
    }),
  );
  const sources = [imported, ...dependencies.flat()];
  return sources.filter(
    (source, index) => sources.findIndex((entry) => entry.path === source.path) === index,
  );
}

/** The files whose text an import includes in the document, instead of loading a module. */
const fragmentExtensions = [".md", ".mdx"];

async function contributorsFor(
  path: string,
  source: string,
  seen: Set<string>,
  context: AnalysisContext,
): Promise<{
  blocks: SourceBlock[];
  fragments: SourceBlock[];
  readable: string;
  /** The text of each file the blocks were cut from: this one and each fragment it includes. */
  texts: ReadonlyMap<string, string>;
  /** Each module and package the document imports, then those of each fragment it includes. */
  imports: readonly ModuleImport[];
}> {
  const parsed = parseSource(path, source, context.trees);
  const placeOfImport = ({ specifier, source: { startLine } }: PageImport) => ({
    file: path,
    line: startLine,
    specifier,
  });
  const dependencies = await allInOrder(
    parsed.imports.map(async (entry) => ({
      entry,
      imported: await localImport(path, entry.specifier, context.sourceRoot, context.reads).catch(
        (error: unknown) => {
          throw new PageImportError(placeOfImport(entry), errorText(error));
        },
      ),
    })),
  );
  const resolved = await allInOrder(
    dependencies.map(async ({ entry, imported }) => {
      if (imported === undefined || seen.has(imported.path) === true)
        return { entry, imported, fragment: undefined, dataFiles: [], readerReadable: undefined };
      const fragment = fragmentExtensions.includes(extname(imported.path))
        ? await contributorsFor(
            imported.path,
            imported.source,
            new Set([...seen, imported.path]),
            context,
          ).catch((error: unknown) => {
            throw unusableImport(placeOfImport(entry), error);
          })
        : undefined;
      const dataFiles =
        fragment === undefined &&
        imported.implementationOnly === false &&
        parsed.blocks.some(
          (block) => entry.identifiers.some((identifier) => usedAsData(block, identifier)) === true,
        ) === true
          ? await dataSources(imported, seen, context).catch((error: unknown) => {
              throw unusableImport(placeOfImport(entry), error);
            })
          : [];
      return {
        entry,
        imported,
        fragment,
        dataFiles,
        readerReadable:
          imported.implementationOnly === true
            ? undefined
            : customReadable(imported.path, imported.source),
      };
    }),
  );
  const blocks = parsed.blocks.map((block) => {
    const data = resolved.filter(
      ({ entry, imported, fragment }) =>
        imported !== undefined &&
        imported.implementationOnly === false &&
        fragment === undefined &&
        entry.identifiers.some((identifier) => usedAsData(block, identifier)) === true,
    );
    const fragments = resolved.flatMap(({ entry, imported, fragment }) =>
      imported !== undefined &&
      fragment !== undefined &&
      entry.identifiers.some((identifier) => new RegExp(`<${identifier}\\b`).test(block.raw)) ===
        true
        ? [{ entry, imported, fragment }]
        : [],
    );
    const customReadables = resolved.flatMap(({ entry, readerReadable }) =>
      readerReadable !== undefined &&
      entry.identifiers.some((identifier) => new RegExp(`<${identifier}\\b`).test(block.raw)) ===
        true
        ? [readerReadable]
        : [],
    );
    return {
      ...block,
      version: contributingVersion(block.raw, [
        ...block.contributors.map((reference) => physicalSlice(source, reference)),
        ...data.flatMap(({ dataFiles }) => dataFiles.map((entry) => entry.source)),
        ...customReadables.map((entry) => entry.raw),
        ...fragments.flatMap(({ imported, fragment }) => [
          imported.source,
          ...fragment.blocks.map((entry) => entry.version),
          ...fragment.fragments.map((entry) => entry.version),
        ]),
      ]),
      contributors: [
        ...block.contributors,
        ...customReadables.map((entry) => entry.source),
        ...data.flatMap(({ dataFiles }) =>
          dataFiles.map((entry) => wholeFile(entry.path, entry.source, "data")),
        ),
        ...fragments.map(({ imported }) => wholeFile(imported.path, imported.source, "fragment")),
      ],
      implementations: resolved.flatMap(({ entry, imported, fragment }) =>
        imported !== undefined &&
        fragment === undefined &&
        entry.identifiers.some((identifier) => new RegExp(`<${identifier}\\b`).test(block.raw)) ===
          true
          ? [wholeFile(imported.path, imported.source, "implementation")]
          : [],
      ),
      readable: [
        block.readable,
        ...customReadables.map((entry) => entry.readable),
        ...data.flatMap(({ dataFiles }) => dataFiles.map((entry) => literalText(entry.source))),
        ...fragments.map(({ fragment }) => fragment.readable),
      ]
        .filter((text) => text.length > 0)
        .join("\n"),
    };
  });
  const fragments = resolved.flatMap(({ entry, fragment }) => {
    if (fragment === undefined) return [];
    const invocations = blocks
      .filter(
        (block) =>
          entry.identifiers.some((identifier) =>
            new RegExp(`<${identifier}\\b`).test(block.raw),
          ) === true,
      )
      .map((block) => block.source);
    return [...fragment.blocks, ...fragment.fragments].map((block) => ({
      ...block,
      contributors: [...block.contributors, ...invocations],
    }));
  });
  return {
    blocks,
    fragments,
    readable: blocks.map((block) => block.readable).join("\n"),
    texts: new Map([
      [path, source],
      ...resolved.flatMap(({ fragment }) => (fragment === undefined ? [] : [...fragment.texts])),
    ]),
    imports: resolved.flatMap(({ entry, imported, fragment }): readonly ModuleImport[] => {
      if (imported === undefined) return [placeOfImport(entry)];
      if (fragmentExtensions.includes(extname(imported.path)) === true)
        return fragment?.imports ?? [];
      return imported.implementationOnly === true
        ? []
        : [{ ...placeOfImport(entry), module: imported.path }];
    }),
  };
}

export type CorpusLoadOptions = {
  extensions?: readonly string[];
  /** The resource's directory: a page's relative path, and so its route, start there. */
  relativeRoot: string;
  /** The resource the pages belong to: each carries it, and its route names it. */
  resource: ReaderPageResource;
};

/** One selected document that failed to load, with the original error for strict callers. */
export type CorpusDocumentFailure = { path: string; cause: unknown };

/** Every page that loaded, and every selected document that did not. */
export type CorpusLoadReport = {
  pages: ReaderPage[];
  failures: CorpusDocumentFailure[];
};

async function selectedFiles(settings: ReaderSettings, extensions: readonly string[]) {
  const selections = (
    await Promise.all(
      settings.content.map(async (entry) => {
        const files = await filesUnder(entry.root);
        const includes = entry.include.map(globMatcher);
        const excludes = entry.exclude.map(globMatcher);
        return files.filter((path) => {
          const name = relative(entry.root, path).split(sep).join("/");
          return (
            extensions.includes(extname(path)) &&
            includes.some((matches) => matches(name)) === true &&
            excludes.some((matches) => matches(name)) === false
          );
        });
      }),
    )
  ).flat();
  return selections
    .filter((path, index) => selections.indexOf(path) === index)
    .sort((left, right) => left.localeCompare(right));
}

/**
 * Analyzes one selected page in full: the page, its facts, the texts its blocks were cut
 * from and where it sits. Rebuilding the page from the other three gives the page.
 */
export async function analyzeCorpusPage(
  settings: ReaderSettings,
  options: CorpusLoadOptions,
  selected: string,
  reads: AnalysisReads = directReads,
  trees: ParsedTrees = new Map(),
) {
  // One spelling of the path: the page's own and the one its blocks and texts are keyed by.
  const path = resolve(selected);
  const source = await readFile(path, "utf8");
  const analyzed = analyzePage(path, source, trees);
  const contributions = await contributorsFor(path, source, new Set([path]), {
    sourceRoot: settings.sourceRoot,
    reads,
    trees,
  });
  const place = placeOf(options, path);
  const page: ReaderPage = {
    ...analyzed,
    relativePath: place.relativePath,
    route: pageRoute(options.resource, place.relativePath),
    blocks: [...contributions.blocks, ...contributions.fragments],
    searchText: [analyzed.searchText, contributions.readable].join("\n"),
    resource: options.resource,
  };
  return {
    page,
    facts: factsOf(
      page,
      analyzed.blocks.map((block) => block.readable.length),
      servedFacts(path, source, trees),
      contributions.imports,
    ),
    source,
    texts: contributions.texts,
    place,
  };
}

/** Where the selected page at the resolved `path` sits, in its resource. */
const placeOf = (options: CorpusLoadOptions, path: string): PagePlace => ({
  path,
  relativePath: relative(options.relativeRoot, path).split(sep).join("/"),
  resource: options.resource,
});

/**
 * What serving a page needs from its parse: its authored links, its icon names and the
 * findings the reader shows. With the load's trees, the page's parse is not repeated.
 */
export function servedFacts(path: string, source: string, trees?: ParsedTrees): ServedFacts {
  return {
    links: authoredLinks(authoredTree(path, source, trees)),
    icons: documentIconUses(source, path, trees).flatMap(({ name }) => name ?? []),
    checks: {
      icons: checkDocumentIcons(source, path, trees),
      components: checkDocumentComponents(source, path, trees).findings,
      metadata: readFrontmatter(source, path, trees).findings,
    },
  };
}

/**
 * What a page's analysis depends on beyond the files it reads: the resource and where its paths
 * start.
 */
const analysisKey = (settings: ReaderSettings, options: CorpusLoadOptions) =>
  JSON.stringify([settings.sourceRoot, options.relativeRoot, options.resource]);

/** One selected page, rebuilt from its facts as the reader cache rebuilds it. */
function loadPage(
  settings: ReaderSettings,
  options: CorpusLoadOptions,
  path: string,
  load: CorpusLoad,
): Promise<ReaderPage> {
  const resolved = resolve(path);
  return load.page(
    analysisKey(settings, options),
    resolved,
    async (reads, trees) => {
      const { facts, texts, place, source } = await analyzeCorpusPage(
        settings,
        options,
        path,
        reads,
        trees,
      );
      return { page: rebuildPage(facts, texts, place), facts, source };
    },
    (facts, texts) => rebuildPage(facts, texts, placeOf(options, resolved)),
  );
}

/**
 * Reads only explicitly included documents, walking the content roots on every call. Each selected
 * document loads on its own, so one bad document is reported without hiding its healthy siblings.
 * A document loads when it can be analyzed and the reader can load everything it and its fragments
 * import.
 * @param load - The load of a loader that may reuse a page analyzed before; without one, every
 *   page is analyzed.
 */
export async function loadCorpusReport(
  settings: ReaderSettings,
  options: CorpusLoadOptions,
  load?: CorpusLoad,
): Promise<CorpusLoadReport> {
  if (load === undefined)
    return createCorpusLoader().load((fresh) => loadCorpusReport(settings, options, fresh));
  const paths = await selectedFiles(settings, options.extensions ?? [".mdx"]);
  const checkImports = createImportCheck(settings.sourceRoot);
  const results = await Promise.all(
    paths.map(async (path) => {
      try {
        const page = await loadPage(settings, options, path, load);
        // Checked on every load, and never kept: installing a package changes the answer, and no
        // file a page's analysis read.
        await checkImports(load.factsFor(page).moduleImports);
        return { path, page };
      } catch (cause) {
        return { path, cause };
      }
    }),
  );
  return {
    pages: results.flatMap((result) => ("page" in result ? [result.page] : [])),
    failures: results.flatMap((result) =>
      "cause" in result ? [{ path: result.path, cause: result.cause }] : [],
    ),
  };
}

function uniqueReferences(blocks: SourceBlock[], includeImplementations: boolean) {
  const references = blocks.flatMap((block) => [
    block.source,
    ...block.contributors,
    ...(includeImplementations === true ? (block.implementations ?? []) : []),
  ]);
  return references.filter(
    (reference, index) =>
      references.findIndex(
        (candidate) =>
          candidate.path === reference.path &&
          candidate.startLine === reference.startLine &&
          candidate.endLine === reference.endLine,
      ) === index,
  );
}

/** Formats selected authored blocks with saved-file citations and relevant URL interaction state. */
export function formatCopy(input: CopyInput): string {
  const mode = input.mode ?? "readable";
  const references = uniqueReferences(input.blocks, input.includeImplementations === true);
  const citations = references
    .map(
      (reference) =>
        `${reference.path}:${reference.startLine}-${reference.endLine}${reference.kind === undefined ? "" : ` (${reference.kind})`}`,
    )
    .join("\n");
  const content =
    mode === "raw"
      ? input.blocks.map((block) => block.raw).join("\n\n")
      : (input.readable ??
        input.blocks
          .map((block) => block.readable)
          .filter((text) => text.length > 0)
          .join("\n\n"));
  const importedRaw =
    mode === "raw" && input.sources !== undefined
      ? references
          .flatMap((reference) => {
            const source = input.sources?.[reference.path];
            return reference.kind !== undefined && source !== undefined
              ? [`${reference.path}\n${physicalSlice(source, reference)}`]
              : [];
          })
          .join("\n\n")
      : "";
  const state =
    input.state !== undefined && Object.keys(input.state).length > 0
      ? `Interaction state:\n${JSON.stringify(input.state, null, 2)}`
      : "";
  const resources = (input.resources ?? [])
    .filter(
      (resource, index, entries) =>
        entries.findIndex(
          (entry) =>
            entry.sourceRegistrationId === resource.sourceRegistrationId &&
            entry.name === resource.name &&
            entry.sourcePath === resource.sourcePath,
        ) === index,
    )
    .map(
      (resource) => `${resource.name} (${resource.sourceRegistrationId})\n${resource.sourcePath}`,
    )
    .join("\n");
  if (mode === "reference")
    return [resources.length > 0 ? `Docs resources:\n${resources}` : "", citations]
      .filter((part) => part.length > 0)
      .join("\n\n");
  return [
    content,
    importedRaw,
    state,
    resources.length > 0 ? `Docs resources:\n${resources}` : "",
    citations.length > 0 ? `Sources (physical authored lines):\n${citations}` : "",
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}
