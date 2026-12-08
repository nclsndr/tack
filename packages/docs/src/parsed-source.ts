import { extname } from "node:path";
import type { Root } from "mdast";
import remarkFrontmatter from "remark-frontmatter";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";

const markdownParser = unified().use(remarkParse).use(remarkFrontmatter);
const mdxParser = unified().use(remarkParse).use(remarkMdx).use(remarkFrontmatter);

/**
 * The trees one corpus load has parsed, by path, with the text each was parsed from. The load owns
 * it, so its analyses of a document, and of a fragment several documents include, share one parse,
 * and nothing outlives the load.
 */
export type ParsedTrees = Map<string, { readonly text: string; readonly tree: Root }>;

/**
 * The syntax tree of one authored document: Markdown for a `.md` path, MDX for any other. With
 * `trees`, a path and text parsed before return the same tree. The tree is shared: a caller reads
 * it and never changes it. A parse error is thrown and not remembered.
 */
export function authoredTree(path: string, text: string, trees?: ParsedTrees): Root {
  const known = trees?.get(path);
  if (known !== undefined && known.text === text) return known.tree;
  const tree = (extname(path) === ".md" ? markdownParser : mdxParser).parse(text);
  trees?.set(path, { text, tree });
  return tree;
}
