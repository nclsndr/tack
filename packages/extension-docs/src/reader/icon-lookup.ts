import { type DocsIconHit, type DocsIconLookup } from "@tackup/definitions";
import { lucideVersion, searchDocsIcons, docsIconCategories } from "@tackup/reader/icons";

/**
 * The docs icons matching `word` in their name, category or old Lucide name, grouped by category;
 * without a word, the whole docs icon set.
 */
export function lookUpDocsIcons(word: string | undefined): DocsIconLookup {
  const matches =
    word === undefined
      ? docsIconCategories.flatMap(({ category, names }) =>
          names.map((name) => ({ name, category })),
        )
      : searchDocsIcons(word);
  const categories = docsIconCategories.flatMap(({ category }) => {
    const icons = matches
      .filter((match) => match.category === category)
      .map((match): DocsIconHit =>
        "alias" in match && match.alias !== undefined
          ? { name: match.name, alias: match.alias }
          : { name: match.name },
      );
    return icons.length === 0 ? [] : [{ category, icons }];
  });
  return {
    ...(word === undefined ? {} : { query: word }),
    lucideVersion,
    count: matches.length,
    categories,
  };
}
