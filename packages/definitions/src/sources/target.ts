import { Schema } from "effect";
import { SourceRegistrationIdSchema } from "../shared/identity.ts";

/**
 * How an operand names a source or what a source holds, decided by its spelling alone, before any
 * lookup: a `path`, a registration ID, or a `reference` to a source label, with `name` for what
 * the source holds when it is spelled `label:name`.
 */
export type SourceTarget =
  | { readonly _tag: "path"; readonly path: string }
  | { readonly _tag: "registration"; readonly id: string }
  | { readonly _tag: "reference"; readonly label: string; readonly name?: string };

/** The endings that make a word a path: the files a source, profile, page or bundle is. */
const pathEndings = [".yaml", ".yml", ".md", ".mdx", ".tar.gz"] as const;

/** Whether a word is a registration ID; a plain test, so the word keeps its type either way. */
const isRegistrationId = (spelling: string): boolean =>
  Schema.is(SourceRegistrationIdSchema)(spelling);

/**
 * Whether a word is spelled as a path: it holds a `/`, starts with `.` or `~`, or ends like a
 * source, profile, page or bundle file. A source label holds only `a-z`, `0-9` and `-`, so no label
 * is spelled this way.
 */
export const isPathSpelling = (spelling: string) =>
  spelling.includes("/") ||
  spelling.startsWith(".") ||
  spelling.startsWith("~") ||
  pathEndings.some((ending) => spelling.endsWith(ending));

/** Reads one operand by the target grammar. */
export const parseSourceTarget = (spelling: string): SourceTarget => {
  if (isPathSpelling(spelling) === true) return { _tag: "path", path: spelling };
  if (isRegistrationId(spelling) === true) return { _tag: "registration", id: spelling };
  const colon = spelling.indexOf(":");
  return colon === -1
    ? { _tag: "reference", label: spelling }
    : { _tag: "reference", label: spelling.slice(0, colon), name: spelling.slice(colon + 1) };
};

/** Whether every operand is spelled as a path, so the command needs no state to resolve them. */
export const everyTargetIsPath = (spellings: ReadonlyArray<string>) =>
  spellings.every(isPathSpelling);
