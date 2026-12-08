/**
 * Page stamps: a file each compiled page depends on, holding what its compile draws from beyond its
 * own text, which Rspack cannot see: what its links resolve to against the corpus routes, and the
 * other files its blocks cite, by content. The engine rewrites a stamp only when that changes, so
 * Rspack compiles exactly the pages it affects.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { RsbuildPlugin } from "@rsbuild/core";
import { contentVersion } from "./content-version.ts";
import { linkTargets } from "./source.ts";
import type { ReaderDocument } from "./types.ts";

/** Where the stamp of the page at `path` is kept: beside the build cache, across sessions. */
export const stampPath = (buildCache: string, path: string) =>
  join(
    buildCache,
    "stamps",
    `${createHash("sha256").update(resolve(path)).digest("hex").slice(0, 32)}.json`,
  );

/** Writes a generated file only when its text changed, so an unchanged write starts no update. */
export async function writeChanged(path: string, text: string): Promise<boolean> {
  const previous = await readFile(path, "utf8").catch(() => undefined);
  if (previous === text) return false;
  await writeFile(path, text);
  return true;
}

/**
 * The stamp of one page. The page's own text is not in it, so an edit of the page compiles it once,
 * from the save, and not again from its stamp.
 * @param version - The version of a cited file by path, read once per stamping pass.
 */
async function stampOf(
  document: ReaderDocument,
  links: readonly string[],
  routes: ReadonlyMap<string, string>,
  version: (path: string) => Promise<string>,
): Promise<string> {
  const files = [
    ...new Set(
      document.blocks
        .flatMap((block) => block.contributors)
        .map((reference) => reference.path)
        .filter((path) => path !== document.path),
    ),
  ].sort();
  const contents = await Promise.all(files.map(async (path) => [path, await version(path)]));
  return JSON.stringify({ links: linkTargets(document.path, links, routes), files: contents });
}

/**
 * Writes the stamp of each document whose stamp changed since `written`, which it updates, and
 * forgets each page the documents no longer hold.
 * @param linksOf - The authored link URLs of a document, as its facts keep them: stamping parses
 *   nothing.
 * @returns The paths of the documents whose stamps it wrote.
 */
export async function writeStamps(
  buildCache: string,
  documents: readonly ReaderDocument[],
  written: Map<string, string>,
  linksOf: (document: ReaderDocument) => readonly string[],
): Promise<string[]> {
  const pageRoutes = new Map(documents.map(({ path, route }) => [resolve(path), route]));
  // A fragment many pages cite is read once per pass, not once per page.
  const versions = new Map<string, Promise<string>>();
  const version = (path: string) => {
    const known = versions.get(path);
    if (known !== undefined) return known;
    const read = readFile(path, "utf8").then(contentVersion, () => contentVersion(""));
    versions.set(path, read);
    return read;
  };
  await mkdir(join(buildCache, "stamps"), { recursive: true });
  const changed = await Promise.all(
    documents.map(async (document) => {
      const stamp = await stampOf(document, linksOf(document), pageRoutes, version);
      if (written.get(document.path) === stamp) return [];
      written.set(document.path, stamp);
      await writeChanged(stampPath(buildCache, document.path), stamp);
      return [document.path];
    }),
  );
  const kept = new Set(documents.map((document) => document.path));
  await Promise.all(
    [...written.keys()]
      .filter((path) => kept.has(path) === false)
      .map((path) => {
        written.delete(path);
        return rm(stampPath(buildCache, path), { force: true });
      }),
  );
  return changed.flat();
}

/** Makes each page depend on its stamp, so it compiles again when the stamp changes. */
export const stampPlugin = (buildCache: string): RsbuildPlugin => ({
  name: "tack-page-stamps",
  setup(api) {
    api.transform({ test: /\.mdx?$/ }, ({ code, resourcePath, addDependency }) => {
      addDependency(stampPath(buildCache, resourcePath));
      return code;
    });
  },
});
