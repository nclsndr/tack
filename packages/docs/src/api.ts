import { readFile } from "node:fs/promises";
import { Schema } from "effect";
import { formatCopy } from "./source.ts";
import { contentVersion } from "./content-version.ts";
import type { ReaderDocument, ReaderDocumentResource, ReaderProjectCorpus } from "./types.ts";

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

function sameResource(left: ReaderDocumentResource | undefined, right: ReaderDocumentResource) {
  return (
    left?.sourceRegistrationId === right.sourceRegistrationId &&
    left.name === right.name &&
    left.sourcePath === right.sourcePath
  );
}

/** Refuses stale rendered blocks before formatting a prompt from newly saved source. */
export async function copyFromCorpus(documents: ReaderDocument[], input: unknown): Promise<string> {
  const request = decodeCopyRequest(input);
  const selectedResource = request.resource;
  const selected = request.blocks.map((reference) => {
    const documentsWithBlock = documents.filter((document) =>
      document.blocks.some(
        (candidate) => candidate.id === reference.id && candidate.version === reference.version,
      ),
    );
    const matchingDocuments =
      selectedResource === undefined
        ? documentsWithBlock
        : documentsWithBlock.filter((document) =>
            sameResource(document.resource, selectedResource),
          );
    const document = matchingDocuments[0];
    if (document === undefined)
      throw new Error(
        "Source changed. Wait for the live reader to reload, then select and copy again.",
      );
    const block = document.blocks.find(
      (candidate) => candidate.id === reference.id && candidate.version === reference.version,
    );
    // Coverage skip: documentsWithBlock only contains documents with the exact selected block.
    /* v8 ignore next -- @preserve */
    if (block === undefined)
      throw new Error(
        "Source changed. Wait for the live reader to reload, then select and copy again.",
      );
    return { block, document };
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
      entry.document.resource === undefined ? [] : [entry.document.resource],
    ),
  });
}

/**
 * The revision a browser boots with, and the one status checks compare it against: it changes with
 * each saved source and contributor of the corpus, with its issues, and with the generation the
 * session serves it under.
 */
export function corpusRevision(
  { documents, issues }: Pick<ReaderProjectCorpus, "documents" | "issues">,
  generation: string,
): string {
  const content = contentVersion(
    JSON.stringify({
      documents: documents.map((document) => ({
        path: document.path,
        resource: document.resource,
        source: document.source,
        versions: document.blocks.map((block) => block.version),
      })),
      issues,
    }),
  );
  return `${content}:${generation}`;
}

/** Opens a physical line in VS Code through its registered URL handler. */
export function editorUrl(documents: ReaderDocument[], path: string, line = 1): string {
  if (
    documents.some(
      (document) =>
        document.path === path || document.blocks.some((block) => block.source.path === path),
    ) === false
  )
    throw new Error("Editor target must be a declared document.");
  return `vscode://file${path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}:${Math.max(1, Math.floor(line))}`;
}
