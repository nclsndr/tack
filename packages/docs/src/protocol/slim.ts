/**
 * The corpus the browser loads first: every page without its blocks, source text and search
 * text, which are two thirds of the corpus and more. The open page's details and, once the
 * search box is used, every page's search text come on their own.
 */
import type { ReaderPage } from "../types.ts";
import type { ReaderBoot } from "./boot.ts";

/** A page as the index needs it: no blocks, source or search text. */
export function slimPage(page: ReaderPage): ReaderPage {
  return { ...page, blocks: [], imports: [], source: "", searchText: "" };
}

/** The boot with every page slim. */
export function slimBoot(boot: ReaderBoot): ReaderBoot {
  return { ...boot, pages: boot.pages.map(slimPage) };
}

/** Every page's search text, by path. */
export function searchTexts(boot: ReaderBoot): Record<string, string> {
  return Object.fromEntries(boot.pages.map((page) => [page.path, page.searchText]));
}

/**
 * The boot the reader renders: each page whole when its details are loaded, otherwise slim
 * with its search text once that is loaded.
 */
export function viewBoot(
  boot: ReaderBoot,
  details: ReadonlyMap<string, ReaderPage>,
  texts: Readonly<Record<string, string>> | undefined,
): ReaderBoot {
  return {
    ...boot,
    pages: boot.pages.map((page) => {
      const whole = details.get(page.path);
      if (whole !== undefined) return whole;
      const searchText = texts?.[page.path];
      return searchText === undefined ? page : { ...page, searchText };
    }),
  };
}
