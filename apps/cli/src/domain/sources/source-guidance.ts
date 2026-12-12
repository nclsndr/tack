import { oneLine } from "../word-lists.ts";
import type { SourceDeclaration } from "./source-schema.ts";

/** The characters of a source description: one sentence that names what the source holds. */
export const sourceDescriptionLimit = 160;

/** The characters of one guidance `when` line: one short trigger. */
export const guidanceWhenLimit = 120;

/**
 * The characters of every `when` line of one source's guidance together, as the description of its
 * guidance skill joins them ({@link guidanceWhens}), separators included.
 */
export const guidanceWhensLimit = 360;

/** The UTF-8 bytes of one guidance body. */
export const guidanceBodyLimit = 1024;

/** The UTF-8 bytes of every body of one source's guidance together, which its guidance skill inlines. */
export const guidanceBodiesLimit = 2048;

/** The UTF-8 size of `text`, the size an agent reads. */
const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** One source's guidance, as its declaration holds it. */
export type Guidance = NonNullable<SourceDeclaration["guidance"]>;

/** Why a description is too long, at its field, or nothing. */
export const descriptionProblems = (description: string): ReadonlyArray<string> =>
  description.length > sourceDescriptionLimit
    ? [
        `The description has ${description.length} characters, over the ${sourceDescriptionLimit} a source description takes: keep it to one sentence that names what the source holds.`,
      ]
    : [];

/** Why a `when` line is too long, at its field, or nothing. */
export const whenProblems = (when: string): ReadonlyArray<string> =>
  when.length > guidanceWhenLimit
    ? [
        `This when has ${when.length} characters, over the ${guidanceWhenLimit} one takes: say in one short line when the guidance applies.`,
      ]
    : [];

/** Why a body is too long, at its field, or nothing. */
export const bodyProblems = (body: string): ReadonlyArray<string> =>
  byteLength(body) > guidanceBodyLimit
    ? [
        `This body has ${byteLength(body)} bytes, over the ${guidanceBodyLimit} one takes: keep only what agents need, and move the rest to a skill or a doc of the source.`,
      ]
    : [];

/** A `when` line as the clause of a sentence: one line, no final period, and a lowercase first word. */
const whenClause = (when: string) => {
  const line = oneLine(when).replace(/\.$/u, "");
  // An acronym such as API keeps its case: only a capital before a lowercase letter goes down.
  return line.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLowerCase());
};

/** What joins two `when` clauses in the description of a guidance skill. */
const whenSeparator = "; ";

/**
 * The `when` lines of one source's guidance as the description of its guidance skill says them:
 * each as a clause, joined by `; `. {@link guidanceWhensLimit} measures this text, so the
 * description keeps to its limit whatever the number of entries.
 */
export const guidanceWhens = (guidance: Guidance) =>
  guidance.map((entry) => whenClause(entry.when)).join(whenSeparator);

/**
 * Why a source's guidance is too long as a whole, at the `guidance` field: its `when` lines as the
 * guidance skill's description joins them, or its bodies together, which the guidance skill shows
 * in full. Each names the size of each entry, so an author sees which to shorten.
 */
export const guidanceProblems = (guidance: Guidance): ReadonlyArray<string> => {
  const whens = guidanceWhens(guidance).length;
  const bodies = guidance.reduce((total, entry) => total + byteLength(entry.body), 0);
  const sizes = (size: (entry: Guidance[number]) => number) =>
    guidance.map((entry, index) => `guidance[${index}]: ${size(entry)}`).join(", ");
  return [
    ...(whens > guidanceWhensLimit
      ? [
          `The when lines take ${whens} characters in all as the guidance skill's description joins them, with ${whenSeparator.length} for each "${whenSeparator}" between two (${sizes((entry) => whenClause(entry.when).length)}), over the ${guidanceWhensLimit} they take together: shorten them, or merge some.`,
        ]
      : []),
    ...(bodies > guidanceBodiesLimit
      ? [
          `The bodies have ${bodies} bytes in all (${sizes((entry) => byteLength(entry.body))}), over the ${guidanceBodiesLimit} they take together: shorten them.`,
        ]
      : []),
  ];
};
