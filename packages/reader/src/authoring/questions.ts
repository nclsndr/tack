import { extname } from "node:path";
import type { Root, RootContent } from "mdast";
import { authoredTree } from "../parsed-source.ts";
import { flag, isElement, literal, type Element } from "./elements.ts";

/** One choice of a declared question, as the page states it. */
export type QuestionOption = {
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
  readonly title: string;
  readonly multiple: boolean;
  readonly options: readonly QuestionOption[];
  readonly line: number;
};

const textOf = (node: Root | RootContent): string =>
  node.type === "text" || node.type === "inlineCode"
    ? node.value
    : "children" in node
      ? node.children.map(textOf).join("")
      : "";

/** Every element named `name` under `node`, also inside the paragraphs MDX wraps them in. */
const named = (node: Root | RootContent, name: string): readonly Element[] => [
  ...(isElement(node) && node.name === name ? [node] : []),
  ...("children" in node ? node.children.flatMap((child) => named(child, name)) : []),
];

/** The `Option` elements of a `Question`, also those MDX wrapped in a paragraph. */
export const optionsOf = (question: Element): readonly Element[] =>
  question.children.flatMap((child) => named(child, "Option"));

/**
 * The questions a document asks, in page order. It reads the document's shared tree, so a
 * document already parsed is not parsed again. A `.md` document renders no components, so it
 * asks none.
 *
 * @param path - The document's path; its extension says whether it is MDX.
 */
export function pageQuestions(source: string, path: string): readonly PageQuestion[] {
  if (extname(path) !== ".mdx") return [];
  return named(authoredTree(path, source), "Question").map((element) => ({
    id: literal(element, "id") ?? "",
    title: literal(element, "title") ?? "",
    multiple: flag(element, "multiple"),
    line: element.position?.start.line ?? 0,
    options: optionsOf(element).map((option) => ({
      value: literal(option, "value") ?? "",
      label: textOf(option).replace(/\s+/g, " ").trim(),
      recommended: flag(option, "recommended"),
    })),
  }));
}
