import { errorText } from "./error-text.ts";
import { createCorpusLoader, type CorpusLoad, type CorpusLoader } from "./corpus/loader.ts";
import { canCheckImports, PageImportError } from "./import-check.ts";
import { resolveReaderResource, resourceRefusal, type ResourceRefusal } from "./resource-config.ts";
import { loadCorpusReport, type CorpusDocumentFailure } from "./source.ts";
import type {
  DocsResourceReference,
  ReaderProjectCorpus,
  ReaderProjectInput,
  ReaderResource,
  ReaderResourceIssue,
  ReaderResourceLoadResult,
} from "./types.ts";

function resourceReference(resource: ReaderResource): DocsResourceReference {
  return {
    sourceRegistrationId: resource.sourceRegistrationId,
    name: resource.name,
  };
}

/** Options for one project corpus load. */
export type ProjectCorpusOptions = {
  /** The loader of the session the load belongs to; without one, every page is analyzed. */
  readonly loader?: CorpusLoader;
};

/** Names the document and its cause once, without repeating a path the cause already carries. */
function documentIssue(
  resource: ReaderResource,
  sourcePath: string,
  failure: CorpusDocumentFailure,
): ReaderResourceIssue {
  const message = errorText(failure.cause);
  return {
    resource: resourceReference(resource),
    sourcePath,
    code: "document-load",
    path: failure.path,
    message: message.includes(failure.path) ? message : `${failure.path}: ${message}`,
  };
}

/** Loads the pages of one resource, or fails with the reason the reader refuses it. */
async function loadResource(resource: ReaderResource, load?: CorpusLoad) {
  const { resource: loaded, settings } = await resolveReaderResource(resource);
  const report = await loadCorpusReport(
    settings,
    {
      extensions: [".md", ".mdx"],
      relativeRoot: loaded.directoryPath,
      resource: { ...resourceReference(loaded), sourcePath: loaded.sourcePath },
    },
    load,
  );
  return { ...report, resource: loaded, settings };
}

async function loadResourceCorpus(
  resource: ReaderResource,
  load: CorpusLoad,
): Promise<ReaderResourceLoadResult> {
  const { resource: loaded, settings, pages, failures } = await loadResource(resource, load);
  return {
    resource: loaded,
    pages,
    issues: failures.map((failure) => documentIssue(loaded, loaded.sourcePath, failure)),
    settings,
  };
}

/** What keeps a docs resource, or pages of it, out of the reader. */
export type ResourceCheck = {
  /** Why the reader refuses the whole resource; absent when it accepts it. */
  readonly refusal?: ResourceRefusal;
  /** Each import that makes the reader skip a page, once however many pages need it. */
  readonly failedImports: ReadonlyArray<Pick<PageImportError, "file" | "line" | "reason">>;
  /** Whether packages and modules were checked too: not without the payload package. */
  readonly importsChecked: boolean;
};

/**
 * Checks one docs resource with the load the reader, search and `tack docs` run, so it finds what
 * they skip. A page that cannot be parsed is not listed: the figure check reports it.
 */
export const checkReaderResource = (resource: ReaderResource): Promise<ResourceCheck> =>
  loadResource(resource).then(
    ({ failures }) => {
      const failed = failures.flatMap(({ cause }) =>
        cause instanceof PageImportError ? [[cause.message, cause] as const] : [],
      );
      return {
        importsChecked: canCheckImports(),
        failedImports: [...new Map(failed).values()].map(({ file, line, reason }) => ({
          file,
          line,
          reason,
        })),
      };
    },
    (error: unknown) => ({
      refusal: resourceRefusal(error),
      failedImports: [],
      importsChecked: canCheckImports(),
    }),
  );

/**
 * Loads every selected docs resource independently so one saved-source error leaves healthy docs
 * usable. Inside a resource each selected page is also independent: a bad page yields its
 * own issue, and a bad resource-level configuration makes only that resource unavailable. With the
 * session's `loader`, a page an earlier load analyzed is analyzed again only when a file it
 * was analyzed from changed.
 */
export async function loadProjectCorpus(
  input: ReaderProjectInput,
  options: ProjectCorpusOptions = {},
): Promise<ReaderProjectCorpus> {
  const resources = await (options.loader ?? createCorpusLoader()).load((load) =>
    Promise.all(
      input.resources.map(async (resource): Promise<ReaderResourceLoadResult> => {
        try {
          return await loadResourceCorpus(resource, load);
        } catch (error) {
          const issue: ReaderResourceIssue = {
            resource: resourceReference(resource),
            sourcePath: resource.sourcePath,
            code: "resource-load",
            ...resourceRefusal(error),
          };
          return { resource, pages: [], issues: [issue] };
        }
      }),
    ),
  );
  const issues = [...input.issues, ...resources.flatMap((resource) => resource.issues)];
  return {
    pages: resources.flatMap((resource) => resource.pages),
    resources,
    issues,
    complete: issues.length === 0,
  };
}
