import { relative } from "node:path";
import type { ServedFacts } from "./corpus/facts.ts";
import { resourceIdentity } from "./resource.ts";
import { corpusRevision } from "./api.ts";
import type { ReaderBoot } from "./protocol/boot.ts";
import type {
  ReaderCheckout,
  ReaderPage,
  ReaderProjectCorpus,
  ReaderProjectInput,
} from "./types.ts";

/**
 * Builds the payload the reader boots with in the browser for one served corpus.
 * @param options.generation - The session's generation with its settings digest (see
 * `sessionGeneration`); with the corpus it fixes the revision the status route reports once the
 * corpus is published.
 * @param options.checkout - What the project root had checked out when the corpus loaded. The
 * status route keeps it fresh afterwards.
 * @param options.version - The Tack release stamp the CLI passed, left out when none was passed.
 * @param options.reviews - Whether the session takes reviews.
 * @param options.checksOf - A page's icon, component and metadata findings, as its facts keep
 *   them: a boot is built on every save and checks nothing again.
 */
export function readerBoot(options: {
  input: ReaderProjectInput;
  corpus: ReaderProjectCorpus;
  generation: string;
  token: string;
  checkout: ReaderCheckout | null;
  version?: string | undefined;
  reviews?: boolean | undefined;
  checksOf: (page: ReaderPage) => ServedFacts["checks"];
}): ReaderBoot {
  const { input, corpus, checksOf } = options;
  const { pages } = corpus;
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
      types: [...new Set(pages.flatMap((page) => page.metadata.type ?? []))],
      statuses: [...new Set(pages.flatMap((page) => page.metadata.status ?? []))],
      tags: [...new Set(pages.flatMap((page) => page.metadata.tags))],
    },
    pages,
    issues: corpus.issues,
    iconIssues: pages.flatMap((page) => checksOf(page).icons),
    componentIssues: pages.flatMap((page) => checksOf(page).components),
    metadataIssues: pages.flatMap((page) => checksOf(page).metadata),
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
