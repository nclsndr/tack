import { readFile } from "node:fs/promises";
import { Schema } from "effect";
import { formatCopy } from "./source.ts";
import { contentVersion } from "./content-version.ts";
import type { ReaderPage, ReaderPageResource, ReaderProjectCorpus } from "./types.ts";

const resource = Schema.Struct({
  sourceRegistrationId: Schema.String,
  name: Schema.String,
  sourcePath: Schema.String,
});
const copyRequest = Schema.Struct({
  blocks: Schema.Array(Schema.Struct({ id: Schema.String, version: Schema.String })).check(
    Schema.isMinLength(1),
  ),
  readable: Schema.optional(Schema.String),
  mode: Schema.optional(Schema.Literals(["readable", "raw", "reference"])),
  state: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  includeImplementations: Schema.optional(Schema.Boolean),
  resource: Schema.optional(resource),
});
/** Every object of a copy request is strict: an unknown key refuses the request. */
const decodeCopyRequest = Schema.decodeUnknownSync(copyRequest, {
  errors: "all",
  onExcessProperty: "error",
});

function sameResource(left: ReaderPageResource | undefined, right: ReaderPageResource) {
  return (
    left?.sourceRegistrationId === right.sourceRegistrationId &&
    left.name === right.name &&
    left.sourcePath === right.sourcePath
  );
}

/** Refuses stale rendered blocks before formatting a prompt from newly saved source. */
export async function copyFromCorpus(pages: ReaderPage[], input: unknown): Promise<string> {
  const request = decodeCopyRequest(input);
  const selectedResource = request.resource;
  const selected = request.blocks.map((reference) => {
    const pagesWithBlock = pages.filter((page) =>
      page.blocks.some(
        (candidate) => candidate.id === reference.id && candidate.version === reference.version,
      ),
    );
    const matchingPages =
      selectedResource === undefined
        ? pagesWithBlock
        : pagesWithBlock.filter((page) => sameResource(page.resource, selectedResource));
    const page = matchingPages[0];
    if (page === undefined)
      throw new Error(
        "Source changed. Wait for the live reader to reload, then select and copy again.",
      );
    const block = page.blocks.find(
      (candidate) => candidate.id === reference.id && candidate.version === reference.version,
    );
    // Coverage skip: pagesWithBlock only contains pages with the exact selected block.
    /* v8 ignore next -- @preserve */
    if (block === undefined)
      throw new Error(
        "Source changed. Wait for the live reader to reload, then select and copy again.",
      );
    return { block, page };
  });
  const blocks = selected.map((entry) => entry.block);
  const references = blocks.flatMap((block) => [
    ...block.contributors,
    ...(request.includeImplementations === true ? (block.implementations ?? []) : []),
  ]);
  const sources =
    request.mode === "raw"
      ? Object.fromEntries(
          await Promise.all(
            references.map(async (reference) => [
              reference.path,
              await readFile(reference.path, "utf8"),
            ]),
          ),
        )
      : {};
  return formatCopy({
    blocks,
    sources,
    ...(request.readable === undefined ? {} : { readable: request.readable }),
    ...(request.mode === undefined ? {} : { mode: request.mode }),
    ...(request.state === undefined ? {} : { state: request.state }),
    ...(request.includeImplementations === undefined
      ? {}
      : { includeImplementations: request.includeImplementations }),
    resources: selected.flatMap((entry) =>
      entry.page.resource === undefined ? [] : [entry.page.resource],
    ),
  });
}

/**
 * The revision a browser boots with, and the one status checks compare it against: it changes with
 * each saved source and contributor of the corpus, with its issues, and with the generation the
 * session serves it under.
 */
export function corpusRevision(
  { pages, issues }: Pick<ReaderProjectCorpus, "pages" | "issues">,
  generation: string,
): string {
  const content = contentVersion(
    JSON.stringify({
      pages: pages.map((page) => ({
        path: page.path,
        resource: page.resource,
        source: page.source,
        versions: page.blocks.map((block) => block.version),
      })),
      issues,
    }),
  );
  return `${content}:${generation}`;
}

/** Opens a physical line in VS Code through its registered URL handler. */
export function editorUrl(pages: ReaderPage[], path: string, line = 1): string {
  if (
    pages.some(
      (page) => page.path === path || page.blocks.some((block) => block.source.path === path),
    ) === false
  )
    throw new Error("Editor target must be a declared document.");
  return `vscode://file${path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}:${Math.max(1, Math.floor(line))}`;
}
