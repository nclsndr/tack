/**
 * What the reader engine serves of a corpus: the generated module that makes each document a page,
 * and which saved files concern the reader at all.
 */
import { isAbsolute, relative, sep } from "node:path";
import { readerFile } from "./reader-files.ts";
import { resourceIdentity } from "./resource.ts";
import type { ReaderDocument, ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";

/** Folders whose saves never concern the reader, wherever they are. */
const ignoredFolders = new Set(["node_modules", ".git", ".cache", ".effect-source"]);

/**
 * The generated module that publishes the pages, icons and source modules to the shell. Each
 * document of the corpus is one lazy import, so the corpus alone decides what is a page; an added
 * or removed document rewrites this module, and Rspack compiles that one page.
 */
export function pagesModule(corpus: ReaderProjectCorpus): string {
  const module = (path: string | undefined) =>
    path === undefined ? "Promise.resolve({})" : `import(${JSON.stringify(path)})`;
  const sourceModules = corpus.resources
    .filter((resource) => resource.settings !== undefined)
    .map(
      (resource) =>
        `${JSON.stringify(resourceIdentity(resource.resource))}: async () => { const [navigation, layouts, components] = await Promise.all([${module(resource.settings?.navigation.module)}, ${module(resource.settings?.layouts.module)}, ${module(resource.settings?.components.module)}]); return { Navigation: navigation.Navigation ?? navigation.default, layouts: layouts.layouts ?? layouts.default, components: components.components ?? components.default }; }`,
    )
    .join(",\n  ");
  return `import { publish } from ${JSON.stringify(readerFile("app/registry.ts"))};
import { icons } from "./icons.tsx";

const pages = {
  ${corpus.documents.map((document) => `${JSON.stringify(document.path)}: () => import(${JSON.stringify(document.path)})`).join(",\n  ")}
};
publish({
  pages,
  icons,
  sourceModules: {
  ${sourceModules}
  },
});
// A page added, removed or changed updates this module: it runs again and publishes anew.
if (import.meta.webpackHot) import.meta.webpackHot.accept();
`;
}

/**
 * Whether a saved path is part of what the reader serves: a file of a resource, or a file a block of
 * the served documents draws on, outside dependency, Git and cache folders.
 */
export function readerServes(
  path: string,
  input: ReaderProjectInput,
  documents: readonly ReaderDocument[],
): boolean {
  const relativePath = relative(input.project.root, path).split(sep);
  if (relativePath.some((part) => ignoredFolders.has(part)) === true) return false;
  return (
    input.resources.some((resource) => {
      const rel = relative(resource.sourcePath, path);
      return rel.startsWith("..") === false && isAbsolute(rel) === false;
    }) ||
    documents.some((document) =>
      document.blocks.some((block) =>
        [...block.contributors, ...(block.implementations ?? [])].some(
          (reference) => reference.path === path,
        ),
      ),
    )
  );
}
