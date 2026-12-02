import { extname } from "node:path";
import type { Root, RootContent } from "mdast";
import { authoredTree } from "../parsed-source.ts";
import { flag, isElement, literal, type Element } from "./elements.ts";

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
 * controls, `tack check` checks it, and an answer names it by `id`.
 */
export type PageQuestion = {
  readonly id: string;
  /**
   * Its number on the page, from its position: `1`, `2`, and `1.1` for the first question inside the
   * first. A page never writes it.
   */
  readonly number: string;
  readonly title: string;
  readonly multiple: boolean;
  /** What the reader needs to know to decide, as authored; absent when the page gives none. */
  readonly context?: string;
  readonly options: readonly QuestionOption[];
  readonly line: number;
};

const textOf = (node: Root | RootContent): string =>
  node.type === "text" || node.type === "inlineCode"
    ? node.value
    : "children" in node
      ? node.children.map(textOf).join("")
      : "";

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

/** The options and questions a child of a `Question` is: itself, or a paragraph of them alone. */
const partsIn = (child: RootContent): readonly Element[] => {
  if (child.type !== "paragraph") return partOf(child);
  const inner = child.children.filter((node) => node.type !== "text" || node.value.trim() !== "");
  const parts = inner.flatMap(partOf);
  return parts.length === inner.length ? parts : [];
};

/** The `Option` and `Question` elements that stand directly in a `Question`. */
export const partsOf = (question: Element): readonly Element[] =>
  question.children.flatMap(partsIn);

/** A node as its author wrote it, without the indentation it has inside its `Question`. */
const authoredText = (source: string, node: RootContent): string => {
  const { position } = node;
  // Coverage skip: every node of a parsed document has a position.
  /* v8 ignore next -- @preserve */
  if (position === undefined) return "";
  const indent = new RegExp(`\\n {0,${position.start.column - 1}}`, "g");
  return source.slice(position.start.offset, position.end.offset).replace(indent, "\n");
};

/** What a `Question` holds besides its options and questions, as its author wrote it; `undefined` when nothing. */
const contextOf = (source: string, question: Element): string | undefined => {
  const context = question.children
    .filter((child) => partsIn(child).length === 0)
    .map((child) => authoredText(source, child))
    .join("\n\n")
    .trim();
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
    return [
      {
        id: literal(element, "id") ?? "",
        number,
        title: literal(element, "title") ?? "",
        multiple: flag(element, "multiple"),
        line: element.position?.start.line ?? 0,
        ...(context === undefined ? {} : { context }),
        options: partsOf(element)
          .filter((part) => part.name === "Option")
          .map((option, at) => ({
            letter: optionLetter(at),
            value: literal(option, "value") ?? "",
            label: textOf(option).replace(/\s+/g, " ").trim(),
            recommended: flag(option, "recommended"),
          })),
      },
      ...questionsIn(source, element, `${number}.`),
    ];
  });

/**
 * The questions a document asks, in page order. It reads the document's shared tree, so a
 * document already parsed is not parsed again. A `.md` document renders no components, so it
 * asks none.
 *
 * @param path - The document's path; its extension says whether it is MDX.
 */
export function pageQuestions(source: string, path: string): readonly PageQuestion[] {
  if (extname(path) !== ".mdx") return [];
  return questionsIn(source, authoredTree(path, source), "");
}
