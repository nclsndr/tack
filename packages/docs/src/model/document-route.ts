import type { DocsResourceReference } from "../types.ts";

/**
 * The route the reader serves a page at: `/docs/`, its resource's source registration and name, and
 * its path inside the resource's directory without the `.md` or `.mdx` extension. `tack docs serve
 * --page` and `docs review wait` name a page that fails to load by the same route.
 * @param relativePath - The page's path from its resource's directory, with `/` separators.
 */
export const documentRoute = (resource: DocsResourceReference, relativePath: string): string =>
  `/docs/${resource.sourceRegistrationId}/${resource.name}/${relativePath.replace(/\.mdx?$/, "")}`;

/** A route without a trailing `/index` or `/`: the reader serves `a/index` at `a/`, as Rspress does. */
const folded = (path: string): string => path.replace(/\/index$/, "").replace(/\/$/, "");

/**
 * The document the reader shows at `pathname`: the one whose route it is, an index document also
 * at its folder path, and the first document at the root.
 */
export function documentAt<Document extends { readonly route: string }>(
  documents: readonly Document[],
  pathname: string,
): Document | undefined {
  if (pathname === "/") return documents.find((document) => document.route === "/") ?? documents[0];
  return (
    documents.find((document) => document.route === pathname) ??
    documents.find((document) => folded(document.route) === folded(pathname))
  );
}

/**
 * Whether the reader has a page at `pathname`: the root, which is the index even with no
 * document, and every route `documentAt` resolves. The server answers any other route with 404.
 */
export function servesRoute(
  documents: readonly { readonly route: string }[],
  pathname: string,
): boolean {
  return pathname === "/" || documentAt(documents, pathname) !== undefined;
}
