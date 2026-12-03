/** `tack sync --project demo`; a word is quoted only when a shell would otherwise split or expand it. */
export const shellWord = (word: string): string =>
  /^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

/**
 * The flags that select the same place again: `--project NAME` for anything that names a project
 * (a selector, a choice namespace or a link target), `--user`, `--all`, or none for a bare selector.
 */
export const selectorFlags = (selector: {
  readonly _tag: string;
  readonly projectName?: string;
}): ReadonlyArray<string> =>
  selector.projectName !== undefined
    ? ["--project", selector.projectName]
    : selector._tag === "user"
      ? ["--user"]
      : selector._tag === "all"
        ? ["--all"]
        : [];
