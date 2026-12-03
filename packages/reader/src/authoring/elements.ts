import type { Root, RootContent } from "mdast";
import type { MdxJsxFlowElement, MdxJsxTextElement } from "mdast-util-mdx-jsx";

/** A JSX element of an authored MDX tree, in flow or inline. */
export type Element = MdxJsxFlowElement | MdxJsxTextElement;

export const isElement = (node: Root | RootContent): node is Element =>
  node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement";

const attribute = (element: Element, name: string) =>
  element.attributes.find((item) => item.type === "mdxJsxAttribute" && item.name === name);

/** A plain-string attribute, `undefined` when absent or not a plain string. */
export const literal = (element: Element, name: string): string | undefined => {
  const value = attribute(element, name)?.value;
  return typeof value === "string" ? value : undefined;
};

/** A boolean attribute: present without a value, or written `{true}`. */
export const flag = (element: Element, name: string): boolean => {
  const value = attribute(element, name)?.value;
  if (value === undefined) return false;
  if (value === null) return true;
  return typeof value === "object" && value.value.trim() === "true";
};

/** Whether a boolean attribute is absent, or written alone, `{true}` or `{false}`. */
export const isPlainFlag = (element: Element, name: string): boolean => {
  const value = attribute(element, name)?.value;
  return (
    value === undefined ||
    value === null ||
    (typeof value === "object" && ["true", "false"].includes(value.value.trim()))
  );
};

/** Whether an element takes attributes from an object, as `{...props}` does. */
export const hasSpread = (element: Element): boolean =>
  element.attributes.some((item) => item.type === "mdxJsxExpressionAttribute");

/** Whether a node is an expression that holds only a comment, so it shows nothing. */
export const isComment = (node: Root | RootContent): boolean =>
  (node.type === "mdxFlowExpression" || node.type === "mdxTextExpression") &&
  node.value.replace(/\/\*[\s\S]*?\*\//g, "").trim() === "";

/** The names of the JSX elements anywhere in parsed JavaScript, as `estree` or a part of it. */
const jsxNames = (value: unknown): readonly string[] => {
  if (Array.isArray(value) === true) return value.flatMap(jsxNames);
  if (typeof value !== "object" || value === null) return [];
  const opened =
    "type" in value &&
    value.type === "JSXOpeningElement" &&
    "name" in value &&
    typeof value.name === "object" &&
    value.name !== null &&
    "name" in value.name &&
    typeof value.name.name === "string"
      ? [value.name.name]
      : [];
  return [...opened, ...Object.values(value).flatMap(jsxNames)];
};

/**
 * The JSX elements a node writes in JavaScript: in an expression, an import or export, or an
 * attribute's expression. A document's tree does not hold them as elements.
 */
export const namesInExpressions = (node: Root | RootContent): readonly string[] => [
  ...("data" in node ? jsxNames(node.data) : []),
  ...(isElement(node)
    ? node.attributes.flatMap((item) =>
        item.type === "mdxJsxExpressionAttribute"
          ? jsxNames(item.data)
          : typeof item.value === "object" && item.value !== null
            ? jsxNames(item.value.data)
            : [],
      )
    : []),
];
