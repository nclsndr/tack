import { isMap, isNode, isScalar, isSeq, YAMLParseError, type YAMLMap } from "yaml";
import { authoredTree, type ParsedTrees } from "../parsed-source.ts";
import { parseYamlNodes, RepeatedYamlKeyError, type YamlNodes } from "../yaml.ts";

/** A part of a document's frontmatter that is ignored because it cannot be read, by file and line. */
export type MetadataFinding = {
  readonly path: string;
  readonly line: number;
  readonly message: string;
};

/** The fields a document's frontmatter gives; one it leaves out, or leaves empty, is absent. */
type FrontmatterFields = {
  readonly title?: string;
  readonly type?: string;
  readonly status?: string;
  readonly layout?: string;
  readonly tags: readonly string[];
};

/** What a document's frontmatter gives, and what in it is ignored. */
type Frontmatter = {
  readonly fields: FrontmatterFields;
  readonly findings: readonly MetadataFinding[];
};

const noFrontmatter: Frontmatter = { fields: { tags: [] }, findings: [] };

/** The fields that hold one text. */
const textFields = ["title", "type", "status", "layout"] as const;

/** The text of a scalar as its author wrote it, `""` for an empty one, `undefined` for a list or mapping. */
const textOf = (node: unknown): string | undefined => {
  if (isScalar(node) === false) return undefined;
  if (node.value === null) return "";
  // A number or boolean keeps its spelling: `1.10` is not `1.1`.
  return (typeof node.value === "string" ? node.value : (node.source ?? "")).trim();
};

/** Why frontmatter is no YAML the reader reads, on one line, and the line it says so about. */
const yamlFailure = (error: unknown, firstLine: number) => {
  if (error instanceof RepeatedYamlKeyError) return { line: error.lines[1], reason: error.message };
  if (error instanceof YAMLParseError)
    return {
      line: (error.linePos?.[0].line ?? 1) + firstLine - 1,
      reason: (error.message.split("\n")[0] ?? "").replace(/ at line \d+, column \d+:$/, ""),
    };
  // Coverage skip: only YAML nested past the stack's depth throws another error.
  /* v8 ignore next -- @preserve */
  return { line: firstLine, reason: "it is not valid YAML" };
};

/** Reads the fields of parsed frontmatter, each on its own. */
const readFields = (
  { resolved, lineOf }: YamlNodes,
  fields: YAMLMap,
  path: string,
): Frontmatter => {
  const pairOf = (name: string) =>
    fields.items.flatMap(({ key, value }) =>
      isScalar(key) && key.value === name ? [{ name, key, node: resolved(value) }] : [],
    );
  const ignored = (node: Parameters<typeof lineOf>[0], what: string): MetadataFinding => ({
    path,
    line: lineOf(node),
    message: `${what}, so it is ignored`,
  });
  const texts = textFields
    .flatMap(pairOf)
    .map(({ name, key, node }) => ({ name, key, text: textOf(node) }));
  const tags = pairOf("tags").flatMap(({ name, key, node }) =>
    isSeq(node)
      ? node.items.map((item, index) => ({
          at: isNode(item) ? item : key,
          text: textOf(resolved(item)),
          rule: `${name}[${index}] must be text`,
        }))
      : [{ at: key, text: textOf(node), rule: `${name} must be text or a list of text` }],
  );
  return {
    fields: {
      ...Object.fromEntries(
        texts.flatMap(({ name, text }) =>
          text === undefined || text === "" ? [] : [[name, text]],
        ),
      ),
      tags: tags.flatMap(({ text }) => (text === undefined || text === "" ? [] : [text])),
    },
    findings: [
      ...texts.flatMap(({ name, key, text }) =>
        text === undefined ? [ignored(key, `${name} must be text`)] : [],
      ),
      ...tags.flatMap(({ at, text, rule }) => (text === undefined ? [ignored(at, rule)] : [])),
    ],
  };
};

/**
 * The metadata a document's frontmatter gives, read as its author meant it: a number is text, one
 * tag needs no list, and an empty field is absent. What cannot be read never refuses the document:
 * a field that is not text is ignored alone, and frontmatter that is not YAML fields, or names a
 * key twice at any depth, gives no metadata, each with a finding. In sound YAML, a field the reader
 * does not know is ignored without one.
 *
 * @param path - The document's path; its extension says whether it is MDX.
 * @param trees - The trees of the load the document belongs to.
 */
export function readFrontmatter(source: string, path: string, trees?: ParsedTrees): Frontmatter {
  const block = authoredTree(path, source, trees).children.find((node) => node.type === "yaml");
  if (block === undefined) return noFrontmatter;
  // The text starts on the line below the opening `---`.
  const firstLine = (block.position?.start.line ?? 0) + 1;
  const unreadable = (line: number, reason: string): Frontmatter => ({
    ...noFrontmatter,
    findings: [
      {
        path,
        line,
        message: `the frontmatter cannot be read, so it is ignored: ${reason}`,
      },
    ],
  });
  try {
    const nodes = parseYamlNodes(block.value, firstLine);
    if (isMap(nodes.root)) return readFields(nodes, nodes.root, path);
    return nodes.root === null || textOf(nodes.root) === ""
      ? noFrontmatter
      : unreadable(firstLine, "it must hold fields, such as title: Guide");
  } catch (error) {
    const { line, reason } = yamlFailure(error, firstLine);
    return unreadable(line, reason);
  }
}
