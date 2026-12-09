import type { DocsResourceReference } from "../types.ts";

/**
 * The route the reader serves a page at: `/docs/`, its resource's source registration and name, and
 * its path inside the resource's directory without the `.md` or `.mdx` extension. `tack docs serve
 * --page` and `docs review wait` name a page that fails to load by the same route.
 * @param relativePath - The page's path from its resource's directory, with `/` separators.
 */
export const pageRoute = (resource: DocsResourceReference, relativePath: string): string =>
  `/docs/${resource.sourceRegistrationId}/${resource.name}/${relativePath.replace(/\.mdx?$/, "")}`;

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
