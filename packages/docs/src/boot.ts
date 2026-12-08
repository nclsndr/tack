import { relative } from "node:path";
import { checkDocumentComponents, type ComponentFinding } from "./authoring/check.ts";
import { corpusIconIssues, type DocumentIconIssue } from "./icons/collect.ts";
import { resourceIdentity } from "./resource.ts";
import { corpusRevision } from "./api.ts";
import type { ReaderBoot } from "./protocol/boot.ts";
import type { ReaderCheckout, ReaderProjectCorpus, ReaderProjectInput } from "./types.ts";

/** The checks of each document path, with the source they ran on. */
const checked = new Map<
  string,
  { source: string; icons: DocumentIconIssue[]; components: readonly ComponentFinding[] }
>();

/**
 * A document's icon and component findings, run again only when its source changed: a live
 * reader builds a boot on every save, and most documents did not change.
 */
function documentChecks(document: ReaderProjectCorpus["documents"][number]) {
  const known = checked.get(document.path);
  if (known?.source === document.source) return known;
  const result = {
    source: document.source,
    icons: corpusIconIssues([document]),
    components: checkDocumentComponents(document.source, document.path).findings,
  };
  checked.set(document.path, result);
  return result;
}

/**
 * Builds the payload the reader boots with in the browser for one served corpus.
 * @param options.generation - The session's generation with its settings digest (see
 * `sessionGeneration`); with the corpus it fixes the revision the status route reports once the
 * corpus is published.
 * @param options.checkout - What the project root had checked out when the corpus loaded. The
 * status route keeps it fresh afterwards.
 * @param options.version - The Tack release stamp the CLI passed, left out when none was passed.
 * @param options.reviews - Whether the session takes reviews.
 */
export function readerBoot(options: {
  input: ReaderProjectInput;
  corpus: ReaderProjectCorpus;
  generation: string;
  token: string;
  checkout: ReaderCheckout | null;
  version?: string | undefined;
  reviews?: boolean | undefined;
}): ReaderBoot {
  const { input, corpus } = options;
  const { documents } = corpus;
  const served = new Set(documents.map((document) => document.path));
  [...checked.keys()]
    .filter((path) => served.has(path) === false)
    .forEach((path) => checked.delete(path));
  return {
    projectRoot: input.project.root,
    project: { name: input.project.name },
    resources: corpus.resources.map(({ resource }) => ({
      sourceRegistrationId: resource.sourceRegistrationId,
      name: resource.name,
      sourcePath: resource.sourcePath,
      directoryPath: resource.directoryPath,
    })),
    checkout: options.checkout,
    ...(options.version === undefined ? {} : { version: options.version }),
    ...(options.reviews === true ? { reviews: true } : {}),
    metadata: {
      types: [...new Set(documents.flatMap((document) => document.metadata.type ?? []))],
      statuses: [...new Set(documents.flatMap((document) => document.metadata.status ?? []))],
      tags: [...new Set(documents.flatMap((document) => document.metadata.tags))],
    },
    documents,
    issues: corpus.issues,
    iconIssues: documents.flatMap((document) => documentChecks(document).icons),
    componentIssues: documents.flatMap((document) => documentChecks(document).components),
    complete: corpus.complete,
    revision: corpusRevision(corpus, options.generation),
    token: options.token,
    archive: corpus.resources.flatMap(({ resource, settings }) =>
      (settings?.navigation.archive ?? []).map(
        (folder) => `${resourceIdentity(resource)}:${relative(resource.directoryPath, folder)}`,
      ),
    ),
  };
}
