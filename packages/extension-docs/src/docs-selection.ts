import {
  type DocsCatalogView,
  DocsHost,
  type DocsProject,
  type DocsProjectView,
  type DocsSetupGap,
  type DocsStateReader,
  docsSettingsOf,
  type SourceResource,
  type StateHandle,
} from "@tackup/definitions";
import { Effect, FileSystem } from "effect";
import type {
  ReaderProjectInput,
  ReaderResource,
  ReaderResourceIssue,
} from "@tackup/reader/search-core";
import { DocsError, sameDocsResource } from "./docs-error.ts";
import { findDocsEntry } from "./docs-resource.ts";

export type DocsSelector = { readonly projectName?: string; readonly cwd?: string };

const projectSettings = (
  reader: DocsStateReader,
  projectName: string,
  layeredOf: (project: DocsProjectView) => ReadonlyArray<SourceResource>,
): DocsProject => {
  const [settings] = reader.projects.flatMap((project) =>
    project.name === projectName
      ? [docsSettingsOf(projectName, project.slice, project.fixed, layeredOf(project))]
      : [],
  );
  return settings ?? { projectName, attachments: [] };
};

/** The project's docs settings with the docs its profiles bring; no attachments when it has none. */
export const settingsFor = (reader: DocsStateReader, projectName: string): DocsProject =>
  projectSettings(reader, projectName, (project) => project.layered);

/** The docs settings the project itself stores, which a docs command changes. */
export const storedSettingsFor = (reader: DocsStateReader, projectName: string): DocsProject =>
  projectSettings(reader, projectName, () => []);

/** The docs that only an enabled profile attaches to the project. */
export const docsFromProfiles = (
  reader: DocsStateReader,
  projectName: string,
): ReadonlyArray<SourceResource> => {
  const stored = storedSettingsFor(reader, projectName).attachments;
  return settingsFor(reader, projectName).attachments.filter(
    (resource) => stored.some((entry) => sameDocsResource(entry, resource)) === false,
  );
};

/** The deepest registered root that holds the selector's cwd, worded as a docs failure. */
const containingRootOf = (reader: DocsStateReader, selector: DocsSelector) =>
  reader
    .containingRoot(selector.cwd ?? ".", selector.projectName)
    .pipe(
      Effect.mapError(
        (error) => new DocsError({ code: "docs-project-unavailable", message: error.message }),
      ),
    );

/**
 * Names the project a docs mutation changes. An explicit project wins and must be an active
 * registered project. Otherwise the cwd selects the active project owning its deepest containing
 * root, as `docs` and `docs target` do. Mutations change only state, so no root is observed.
 */
export const selectDocsProjectName = Effect.fnUntraced(function* (
  reader: DocsStateReader,
  selector: DocsSelector,
) {
  if (selector.projectName !== undefined) {
    const registered = reader.projects.some(
      (project) => project.active === true && project.name === selector.projectName,
    );
    if (registered === false)
      return yield* Effect.fail(reader.projectNotFound(selector.projectName, ""));
    return selector.projectName;
  }
  const { canonicalCwd, containing } = yield* containingRootOf(reader, selector);
  if (containing === undefined)
    return yield* Effect.fail(reader.projectNotFound(undefined, canonicalCwd));
  return containing.projectName;
});

/**
 * Resolves only an active registered project and one of its canonical roots. Without an explicit
 * project, the cwd selects the project owning its deepest containing root, as target selection
 * does. With an explicit project, the cwd only chooses which of that project's roots to use.
 */
export const selectDocsProject = Effect.fnUntraced(function* (
  reader: DocsStateReader,
  selector: DocsSelector,
) {
  const fs = yield* FileSystem.FileSystem;
  const { canonicalCwd, containing } = yield* containingRootOf(reader, selector);
  const projectName = selector.projectName ?? containing?.projectName;
  const project = reader.projects.find(
    (candidate) => candidate.active === true && candidate.name === projectName,
  );
  if (project === undefined)
    return yield* Effect.fail(reader.projectNotFound(selector.projectName, canonicalCwd));
  const root = containing?.root ?? project.roots[0];
  if (root === undefined)
    return yield* new DocsError({
      code: "docs-project-unavailable",
      message: "The registered project has no active root.",
    });
  const actual = yield* fs
    .realPath(root)
    .pipe(
      Effect.mapError(
        (error) => new DocsError({ code: "docs-project-unavailable", message: error.message }),
      ),
    );
  if (actual !== root)
    return yield* new DocsError({
      code: "docs-project-unavailable",
      message: "The registered root has moved; refresh the project registration.",
    });
  return { project, root };
});

/**
 * Reports an empty setup, which no search or serve can call complete. The next step names the
 * enabled profile to repair, whose docs can be what is missing, or else a healthy catalog resource
 * when one exists, so it is a command that attaches something real.
 */
const docsSetupGap = (
  input: ReaderProjectInput,
  catalog: DocsCatalogView,
  unresolved: DocsProjectView["unresolvedProfiles"],
): DocsSetupGap | undefined => {
  if (input.resources.length + input.issues.length > 0) return undefined;
  const project = input.project.name;
  const [broken] = unresolved;
  if (broken !== undefined)
    return {
      code: "no-docs-attached",
      message: `Project ${project} has no attached docs, but its enabled profile ${broken.name} does not fully resolve, so the docs it names can be missing. Repair the profile first.`,
      next: broken.check,
    };
  const [candidate] = catalog.entries;
  if (candidate === undefined)
    return {
      code: "no-docs-attached",
      message: `Project ${project} has no attached docs and no registered source declares a docs resource. Add a source that declares docs in its tack.yaml, then attach one.`,
      next: "tack source add <path-to-a-source-that-declares-docs>",
    };
  return {
    code: "no-docs-attached",
    message: `Project ${project} has no attached docs, so there is nothing to search or serve. Attach one of the declared docs resources.`,
    next: `tack docs attach ${catalog.reference(candidate)} --project ${project}`,
  };
};

/** Splits one selected project's attachments into healthy reader resources and issues. */
export const projectDocsInput = (
  reader: DocsStateReader,
  catalog: DocsCatalogView,
  projectName: string,
  root: string,
) => {
  const settings = settingsFor(reader, projectName);
  const resources: ReaderResource[] = [];
  const issues: ReaderResourceIssue[] = [];
  for (const resource of settings.attachments) {
    const entry = findDocsEntry(catalog, resource);
    if (entry !== undefined) {
      resources.push({
        ...resource,
        sourcePath: entry.sourcePath,
        directoryPath: entry.directoryPath,
        readerConfig: entry.readerConfig,
      });
    } else {
      const source = reader.sources.find(
        (candidate) => candidate.id === resource.sourceRegistrationId,
      );
      const quarantine = catalog.quarantined.find(
        (item) =>
          item.sourceRegistrationId === resource.sourceRegistrationId &&
          item.name === resource.name,
      );
      const unhealthy = catalog.unhealthySourceIds.includes(resource.sourceRegistrationId);
      issues.push({
        resource,
        sourcePath: source?.canonicalPath ?? "",
        code: quarantine?.code ?? "docs-resource-unavailable",
        message:
          quarantine?.message ??
          (unhealthy === false
            ? "The attached docs resource is no longer declared by its registered source."
            : "The registered source is unavailable."),
      });
    }
  }
  return {
    project: { name: projectName, root },
    resources,
    issues,
    ...(settings.defaultWritingResource === undefined
      ? {}
      : { defaultWritingResource: settings.defaultWritingResource }),
  } satisfies ReaderProjectInput;
};

/** Resolves the project's attached resources and the catalog they were resolved against. */
export const resolveProjectDocsContextFrom = Effect.fnUntraced(function* (
  reader: DocsStateReader,
  catalog: DocsCatalogView,
  selector: DocsSelector,
) {
  const { project, root } = yield* selectDocsProject(reader, selector);
  const input = projectDocsInput(reader, catalog, project.name, root);
  const setup = docsSetupGap(input, catalog, project.unresolvedProfiles);
  return { input, ...(setup === undefined ? {} : { setup }) };
});

/** Resolves one registered reader input and its setup gap without changing state or links. */
export const resolveProjectDocsContext = Effect.fnUntraced(function* (
  state: StateHandle,
  selector: DocsSelector,
) {
  const reader = yield* (yield* DocsHost).read(state);
  return yield* resolveProjectDocsContextFrom(reader, yield* reader.catalog, selector);
});

/** Resolves one registered reader input without changing local state or links. */
export const resolveProjectDocs = Effect.fn("docs.resolveProjectDocs")(function* (
  state: StateHandle,
  selector: DocsSelector,
) {
  return (yield* resolveProjectDocsContext(state, selector)).input;
});
