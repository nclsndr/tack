import { sha256 } from "@tackup/definitions";

/** One line of text: any run of white space, line breaks included, becomes one space. */
export const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");

/**
 * `text` cut to `limit` UTF-16 code units, with an ellipsis in place of what it cuts. Code units
 * are never fewer than characters, so the result keeps to `limit` however a harness counts. A cut
 * never splits a character in two.
 */
export const capped = (text: string, limit: number) =>
  text.length <= limit
    ? text
    : `${text
        .slice(0, limit - 1)
        .replace(/[\uD800-\uDBFF]$/u, "")
        .trimEnd()}…`;

/** The hash of everything a generated skill is rendered from, as 16 hexadecimal characters. */
export const inputsHash = (inputs: unknown) => sha256(JSON.stringify(inputs)).slice(0, 16);

/** The line that says Tack wrote a skill from `origin`, and the hash of its inputs. */
export const writtenLine = (origin: string, hash: string) =>
  `Tack wrote this skill at the last \`tack sync\`, from ${origin}. Do not edit it: the next sync rewrites it. Inputs: \`${hash}\`.`;

/** A `SKILL.md`: its frontmatter, then its body lines. */
export const skillFile = (name: string, description: string, body: ReadonlyArray<string>) =>
  ["---", `name: ${name}`, `description: ${JSON.stringify(description)}`, "---", "", ...body]
    .join("\n")
    .trimEnd()
    .concat("\n");

/** The list line that names who maintains a source, the same in every generated skill. */
export const maintainersLine = (maintainers: ReadonlyArray<string>) =>
  `- Maintainers: ${maintainers.length === 0 ? "none listed" : maintainers.join(", ")}`;

/**
 * What an agent does to change a file linked from a source, the same in every generated skill:
 * a linked file is the source's real file.
 */
export const linkEditRule =
  "Change a linked file in its source, never through a copy. The `manage-tack-sources` skill says how to add one.";
