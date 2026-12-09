import type { StateHandle } from "@tackup/definitions";
import { Effect, FileSystem } from "effect";
import { documentRoute, type ReaderProjectInput } from "@tackup/docs/search-core";
import { DocsError } from "../docs-error.ts";
import { loadCachedProject } from "./reader-cache.ts";
import { posixPath } from "./posix-path.ts";

/** One page of the project's docs: its file, and its route in the reader. */
type Page = { readonly path: string; readonly route: string };

/**
 * Every page of the project's docs with its route, also one that cannot be read right now: a page
 * that fails to load keeps the route it gets once it loads.
 */
export const pagesOf = Effect.fnUntraced(function* (state: StateHandle, input: ReaderProjectInput) {
  const { documents, issues } = yield* loadCachedProject(state, input);
  const skipped = issues.flatMap(({ path, resource }): Page[] =>
    path === undefined
      ? []
      : input.resources
          .filter(
            (declared) =>
              declared.sourceRegistrationId === resource.sourceRegistrationId &&
              declared.name === resource.name,
          )
          .map((declared) => ({
            path,
            route: documentRoute(resource, posixPath.relative(declared.directoryPath, path)),
          })),
  );
  return [...documents.map(({ path, route }) => ({ path, route })), ...skipped];
});

/**
 * The page a command names, among `pages` by their `path`: a page's file, also through a mount, or
 * the end of one page's path; a name for none or for several pages is refused with
 * `docs-review-page`.
 */
export const pageNamed = <A extends { readonly path: string }>(
  named: string,
  cwd: string,
  pages: ReadonlyArray<A>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const full = posixPath.resolve(cwd, named);
    const file = yield* fileSystem.realPath(full).pipe(Effect.orElseSucceed(() => full));
    const suffix = `/${named.replace(/^(?:\.\/)+/, "")}`;
    const exact = pages.filter(({ path }) => path === full || path === file);
    const found =
      named === ""
        ? []
        : exact.length > 0 || posixPath.isAbsolute(named) === true
          ? exact
          : pages.filter(({ path }) => path.endsWith(suffix));
    const [page] = found;
    if (page !== undefined && found.length === 1) return page;
    return yield* new DocsError({
      code: "docs-review-page",
      message:
        page === undefined
          ? `No page of this project is named "${named}". Name the page's file.`
          : `"${named}" names ${found.length} pages. Name one by its file: ${found
              .map(({ path }) => path)
              .toSorted()
              .join(", ")}.`,
    });
  });

/** The route in the reader of the page `named` names, among the project's docs. */
export const pageRoute = Effect.fnUntraced(function* (
  state: StateHandle,
  input: ReaderProjectInput,
  named: string,
  cwd: string,
) {
  return (yield* pageNamed(named, cwd, yield* pagesOf(state, input))).route;
});
