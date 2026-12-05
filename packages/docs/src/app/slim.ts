/**
 * The corpus the browser loads first: every document without its blocks, source text and search
 * text, which are two thirds of the corpus and more. The open document's details and, once the
 * search box is used, every document's search text come on their own.
 */
import type { ReaderBoot } from "../runtime.tsx";
import type { ReaderDocument } from "../types.ts";

/** A document as the index needs it: no blocks, source or search text. */
export function slimDocument(document: ReaderDocument): ReaderDocument {
  return { ...document, blocks: [], imports: [], source: "", searchText: "" };
}

/** The boot with every document slim. */
export function slimBoot(boot: ReaderBoot): ReaderBoot {
  return { ...boot, documents: boot.documents.map(slimDocument) };
}

/** Every document's search text, by path. */
export function searchTexts(boot: ReaderBoot): Record<string, string> {
  return Object.fromEntries(boot.documents.map((document) => [document.path, document.searchText]));
}

/**
 * The boot the reader renders: each document whole when its details are loaded, otherwise slim
 * with its search text once that is loaded.
 */
export function viewBoot(
  boot: ReaderBoot,
  details: ReadonlyMap<string, ReaderDocument>,
  texts: Readonly<Record<string, string>> | undefined,
): ReaderBoot {
  return {
    ...boot,
    documents: boot.documents.map((document) => {
      const whole = details.get(document.path);
      if (whole !== undefined) return whole;
      const searchText = texts?.[document.path];
      return searchText === undefined ? document : { ...document, searchText };
    }),
  };
}
