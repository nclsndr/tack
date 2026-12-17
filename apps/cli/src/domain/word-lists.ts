const conjunction = new Intl.ListFormat("en");
const disjunction = new Intl.ListFormat("en", { type: "disjunction" });

/** Joins words as English prose with "and": `a`, `a and b`, `a, b, and c`. */
export const andList = (words: Iterable<string>): string => conjunction.format(words);

/** Joins words as English prose with "or": `a`, `a or b`, `a, b, or c`. */
export const orList = (words: Iterable<string>): string => disjunction.format(words);

/** One line of prose: any run of white space, line breaks included, becomes one space. */
export const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");
