import { extname } from "node:path";
import type { Root, RootContent } from "mdast";
import { authoredTree, type ParsedTrees } from "../parsed-source.ts";
import { contentVersion } from "../content-version.ts";
import { flag, isComment, isElement, literal, type Element } from "./elements.ts";

/** One choice of a declared question, as the page states it. */
type QuestionOption = {
  /** Its letter in the question, from its position: `a`, `b`, and after `z`, `aa`. */
  readonly letter: string;
  readonly value: string;
  readonly label: string;
  readonly recommended: boolean;
};

/**
 * One question a page asks its reader with `<Question>`: the reader renders it as answer
 * controls, `tack source check` checks it, and an answer names it by `id`.
 */
export type PageQuestion = {
  readonly id: string;
  /**
   * Its number on the page, from its position: `1`, `2`, and `1.1` for the first question inside the
   * first. A document never writes it.
   */
  readonly number: string;
  readonly title: string;
  readonly multiple: boolean;
  /** What the reader needs to know to decide, as authored; absent when the page gives none. */
  readonly context?: string;
  readonly options: readonly QuestionOption[];
  readonly line: number;
  /** A hash of what the question asks, so an answer says which wording it answers. */
  readonly version: string;
};

/** What an expression shows when it is a plain string, such as `{"Label"}`. */
const stringOf = (expression: string): string =>
  /^\s*(["'`])(.*)\1\s*$/s.exec(expression)?.[2] ?? "";

/** The words a node shows, with a space where the reader breaks a line or starts a block. */
const textOf = (node: Root | RootContent): string => {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
      return node.value;
    case "image":
      return node.alt ?? "";
    case "break":
      return " ";
    case "mdxFlowExpression":
    case "mdxTextExpression":
      return stringOf(node.value);
    case "paragraph":
    case "listItem":
      return ` ${node.children.map(textOf).join("")} `;
    default:
      if (isElement(node) && node.name === "br") return " ";
      return "children" in node ? node.children.map(textOf).join("") : "";
  }
};

/** The elements named `name` under `node`, without those inside a `Question` that `node` holds. */
export const nearest = (node: Root | RootContent, name: string): readonly Element[] =>
  "children" in node
    ? node.children.flatMap((child): readonly Element[] =>
        isElement(child) && child.name === name
          ? [child]
          : isElement(child) && child.name === "Question"
            ? []
            : nearest(child, name),
      )
    : [];

/** `node` when it is an `Option` or a `Question`. */
const partOf = (node: RootContent): readonly Element[] =>
  isElement(node) && (node.name === "Option" || node.name === "Question") ? [node] : [];

/** Whether a node shows nothing: a blank text, or a comment. */
const isBlank = (node: RootContent): boolean =>
  (node.type === "text" && node.value.trim() === "") || isComment(node);

/** The options and questions a child of a `Question` is: itself, or a paragraph of them alone. */
export const partsIn = (child: RootContent): readonly Element[] => {
  if (child.type !== "paragraph") return partOf(child);
  const inner = child.children.filter((node) => isBlank(node) === false);
  const parts = inner.flatMap(partOf);
  return parts.length === inner.length ? parts : [];
};

/** The `Option` and `Question` elements that stand directly in a `Question`. */
export const partsOf = (question: Element): readonly Element[] =>
  question.children.flatMap(partsIn);

/** The comments at or below a node. */
const commentsIn = (node: RootContent): readonly RootContent[] =>
  isComment(node) === true ? [node] : "children" in node ? node.children.flatMap(commentsIn) : [];

/** Where a node starts and ends in its source; a parsed document gives every node a position. */
const spanOf = (node: RootContent) => ({
  start: node.position?.start.offset ?? 0,
  end: node.position?.end.offset ?? 0,
});

/**
 * Consecutive nodes as their author wrote them, without their comments and without the indentation
 * or quote marks they have before their first line.
 */
const authoredText = (source: string, nodes: readonly RootContent[]): string => {
  const spans = nodes.map(spanOf);
  const start = Math.min(...spans.map((span) => span.start));
  const end = Math.max(...spans.map((span) => span.end));
  const cuts = nodes.flatMap(commentsIn).map(spanOf);
  const text = [...cuts, { start: end, end }].reduce(
    (sofar, cut) => ({ text: sofar.text + source.slice(sofar.at, cut.start), at: cut.end }),
    { text: "", at: start },
  ).text;
  const before = source.slice(source.lastIndexOf("\n", start - 1) + 1, start);
  const prefix = /^[\s>]*$/.test(before) ? before : "";
  return text
    .split(/\r?\n/)
    .map((line, index) => {
      if (index === 0 || prefix === "") return line;
      if (line.startsWith(prefix)) return line.slice(prefix.length);
      return line.trim() === prefix.trim() ? "" : line.trimStart();
    })
    .join("\n")
    .trim();
};

/** What a `Question` holds besides its options and questions, as its author wrote it; `undefined` when nothing. */
const contextOf = (source: string, question: Element): string | undefined => {
  const runs = question.children.reduce<readonly (readonly RootContent[])[]>(
    (sofar, child) =>
      partsIn(child).length > 0
        ? [...sofar, []]
        : [...sofar.slice(0, -1), [...(sofar.at(-1) ?? []), child]],
    [[]],
  );
  const context = runs
    .filter((run) => run.some((node) => isBlank(node) === false))
    .map((run) => authoredText(source, run))
    .filter((text) => text !== "")
    .join("\n\n");
  return context === "" ? undefined : context;
};

const letters = "abcdefghijklmnopqrstuvwxyz";

/** The letter of the option at `position` in its question: `a` to `z`, then `aa`. */
export const optionLetter = (position: number): string =>
  `${position < letters.length ? "" : optionLetter(Math.floor(position / letters.length) - 1)}${letters.charAt(position % letters.length)}`;

/** The questions under `node` in page order, each before the ones inside it. */
const questionsIn = (
  source: string,
  node: Root | Element,
  prefix: string,
): readonly PageQuestion[] =>
  nearest(node, "Question").flatMap((element, position) => {
    const number = `${prefix}${position + 1}`;
    const context = contextOf(source, element);
    const asked = {
      title: literal(element, "title") ?? "",
      multiple: flag(element, "multiple"),
      ...(context === undefined ? {} : { context }),
      options: partsOf(element)
        .filter((part) => part.name === "Option")
        .map((option, at) => ({
          letter: optionLetter(at),
          value: literal(option, "value") ?? "",
          label: textOf(option).replace(/\s+/g, " ").trim(),
          recommended: flag(option, "recommended"),
        })),
    };
    return [
      {
        id: literal(element, "id") ?? "",
        number,
        ...asked,
        line: element.position?.start.line ?? 0,
        version: contentVersion(JSON.stringify(asked)),
      },
      ...questionsIn(source, element, `${number}.`),
    ];
  });

/**
 * The questions a document asks, in order. With a load's trees, a document the load already
 * parsed is not parsed again. A `.md` document renders no components, so it asks none.
 *
 * @param path - The document's path; its extension says whether it is MDX.
 */
export function documentQuestions(
  source: string,
  path: string,
  trees?: ParsedTrees,
): readonly PageQuestion[] {
  if (extname(path) !== ".mdx") return [];
  return questionsIn(source, authoredTree(path, source, trees), "");
}
