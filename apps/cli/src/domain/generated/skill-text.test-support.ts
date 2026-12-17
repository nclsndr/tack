import { parseDocument } from "yaml";

/** The frontmatter and the body of a `SKILL.md` that `skillFile` rendered. */
export const partsOf = (text: string) => {
  const [, frontmatter = "", body = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  return { frontmatter: parseDocument(frontmatter).toJS() as unknown, body };
};
