import { extname } from "node:path";
import type { Root, RootContent } from "mdast";
import { authoredTree } from "../parsed-source.ts";
import { flag, isElement, literal, type Element } from "./elements.ts";

/** One choice of a declared question, as the page states it. */
type QuestionOption = {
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

/** Every element named `name` under `node`, also inside the paragraphs MDX wraps them in. */
export const named = (node: Root | RootContent, name: string): readonly Element[] => [
  ...(isElement(node) && node.name === name ? [node] : []),
  ...("children" in node ? node.children.flatMap((child) => named(child, name)) : []),
];

/** The options a child of a `Question` is: itself, or a paragraph MDX made of options alone. */
const optionsIn = (child: RootContent): readonly Element[] => {
  if (isElement(child) && child.name === "Option") return [child];
  if (child.type !== "paragraph") return [];
  const parts = child.children.filter((part) => part.type !== "text" || part.value.trim() !== "");
  const options = parts.flatMap((part): readonly Element[] =>
    isElement(part) && part.name === "Option" ? [part] : [],
  );
  return options.length === parts.length ? options : [];
};

/** The `Option` elements that stand directly in a `Question`. */
export const optionsOf = (question: Element): readonly Element[] =>
  question.children.flatMap(optionsIn);

/** A node as its author wrote it, without the indentation it has inside its `Question`. */
const authoredText = (source: string, node: RootContent): string => {
  const { position } = node;
  // Coverage skip: every node of a parsed document has a position.
  /* v8 ignore next -- @preserve */
  if (position === undefined) return "";
  const indent = new RegExp(`\\n {0,${position.start.column - 1}}`, "g");
  return source.slice(position.start.offset, position.end.offset).replace(indent, "\n");
};

/** What a `Question` holds besides its options, as its author wrote it; `undefined` when nothing. */
const contextOf = (source: string, question: Element): string | undefined => {
  const context = question.children
    .filter((child) => optionsIn(child).length === 0)
    .map((child) => authoredText(source, child))
    .join("\n\n")
    .trim();
  return context === "" ? undefined : context;
};

/**
 * The questions a document asks, in page order. It reads the document's shared tree, so a
 * document already parsed is not parsed again. A `.md` document renders no components, so it
 * asks none.
 *
 * @param path - The document's path; its extension says whether it is MDX.
 */
export function pageQuestions(source: string, path: string): readonly PageQuestion[] {
  if (extname(path) !== ".mdx") return [];
  return named(authoredTree(path, source), "Question").map((element) => {
    const context = contextOf(source, element);
    return {
      id: literal(element, "id") ?? "",
      title: literal(element, "title") ?? "",
      multiple: flag(element, "multiple"),
      line: element.position?.start.line ?? 0,
      ...(context === undefined ? {} : { context }),
      options: optionsOf(element).map((option) => ({
        value: literal(option, "value") ?? "",
        label: textOf(option).replace(/\s+/g, " ").trim(),
        recommended: flag(option, "recommended"),
      })),
    };
  });
}
