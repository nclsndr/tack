import type { DocsResourceReference, ReaderResourceIssue } from "../types.ts";

/**
 * The route the reader serves a page at: `/docs/`, its resource's source registration and name, and
 * its path inside the resource's directory without the `.md` or `.mdx` extension.
 * @param relativePath - The page's path from its resource's directory, with `/` separators.
 */
export const pageRoute = (resource: DocsResourceReference, relativePath: string): string =>
  `/docs/${resource.sourceRegistrationId}/${resource.name}/${relativePath.replace(/\.mdx?$/, "")}`;

/** A page a load skipped: its document, the route it gets once the document loads, and why. */
export type SkippedPage = {
  readonly path: string;
  readonly route: string;
  readonly message: string;
};

/**
 * The pages `issues` say a load skipped. The reader shows the reason at the route, and `tack docs
 * serve --page` and `docs review wait` name the page by it.
 * @param resources - The loaded resources, whose directories the issues' paths lie in.
 */
export const skippedPages = (
  resources: readonly (DocsResourceReference & { readonly directoryPath: string })[],
  issues: readonly ReaderResourceIssue[],
): readonly SkippedPage[] =>
  issues.flatMap(({ path, resource, message }) => {
    const directory = resources.find(
      ({ sourceRegistrationId, name }) =>
        sourceRegistrationId === resource.sourceRegistrationId && name === resource.name,
    )?.directoryPath;
    return path === undefined ||
      directory === undefined ||
      path.startsWith(`${directory}/`) === false
      ? []
      : [{ path, route: pageRoute(resource, path.slice(directory.length + 1)), message }];
  });

/** A route without a trailing `/index` or `/`: the reader serves `a/index` at `a/`, as Rspress does. */
const folded = (path: string): string => path.replace(/\/index$/, "").replace(/\/$/, "");

/**
 * The page the reader shows at `pathname`: the one whose route it is, an index page also
 * at its folder path, and the first page at the root.
 */
export function pageAt<Page extends { readonly route: string }>(
  pages: readonly Page[],
  pathname: string,
): Page | undefined {
  if (pathname === "/") return pages.find((page) => page.route === "/") ?? pages[0];
  return (
    pages.find((page) => page.route === pathname) ??
    pages.find((page) => folded(page.route) === folded(pathname))
  );
}

/**
 * Whether the reader has a page at `pathname`: the root, which is the index even with no
 * page, and every route `pageAt` resolves. The server answers any other route with 404.
 */
export function servesRoute(
  pages: readonly { readonly route: string }[],
  pathname: string,
): boolean {
  return pathname === "/" || pageAt(pages, pathname) !== undefined;
}
