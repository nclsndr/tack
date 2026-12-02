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
