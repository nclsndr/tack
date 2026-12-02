import {
  type DocsCatalogView,
  DocsDestinationSchema,
  DocsHost,
  type DocsList,
  DocsMountStateSchema,
  type DocsProject,
  DocsResourceReferenceSchema,
  type DocsStateReader,
  type DocsTarget,
  docsSliceOf,
  type MountStatus,
  type SourceResource,
  type StateHandle,
} from "@tackup/definitions";
import { Effect, Path, Schema } from "effect";
import { DocsError, sameDocsResource } from "./docs-error.ts";
import {
  projectDocsInput,
  resolveProjectDocsContextFrom,
  selectDocsProject,
  selectDocsProjectName,
  settingsFor,
  storedSettingsFor,
  type DocsSelector,
} from "./docs-selection.ts";
import {
  docsDestinationPath,
  findDocsEntry,
  inspectCatalog,
  resolveDocsResource,
} from "./docs-resource.ts";
import { docsMountRequests } from "./docs-links.ts";
import { ReaderCorpus } from "./services/reader-corpus.ts";
export { resolveProjectDocs } from "./docs-selection.ts";

/** A docs resource as an operator names it, optionally qualified by source label or ID. */
export type DocsResourceRequest = { readonly reference: string };

const decodeResource = (resource: SourceResource) =>
  Schema.decodeUnknownEffect(DocsResourceReferenceSchema)(resource).pipe(
    Effect.mapError(
      (error) => new DocsError({ code: "docs-resource-invalid", message: error.message }),
    ),
  );
const decodeName = (name: string) =>
  Schema.decodeUnknownEffect(DocsResourceReferenceSchema.fields.name)(name).pipe(
    Effect.mapError(
      (error) => new DocsError({ code: "docs-resource-invalid", message: error.message }),
    ),
  );
/** Validates the requested name, then resolves the request to one source-qualified identity. */
const resolveRequest = Effect.fnUntraced(function* (
  catalog: DocsCatalogView,
  request: DocsResourceRequest,
) {
  yield* decodeName(request.reference.split(":").at(-1) ?? "");
  return yield* decodeResource(yield* resolveDocsResource(catalog, request.reference));
});
const isAttached = (settings: DocsProject, resource: SourceResource) =>
  settings.attachments.some((entry) => sameDocsResource(entry, resource));

/**
 * Changes the docs settings of the project the selector names, after the fixed-profile refusal:
 * `change` returns the new settings, which the host stores as the project's docs slice.
 */
const changeSettings = <E, R>(
  state: StateHandle,
  selector: DocsSelector,
  change: (settings: DocsProject, reader: DocsStateReader) => Effect.Effect<DocsProject, E, R>,
) =>
  Effect.gen(function* () {
    const host = yield* DocsHost;
    return yield* host.mutate(state, (reader) =>
      Effect.gen(function* () {
        const projectName = yield* selectDocsProjectName(reader, selector);
        yield* reader.refuseFixed(projectName);
        const next = yield* change(storedSettingsFor(reader, projectName), reader);
        return { projectName, slice: docsSliceOf(next), value: next };
      }),
    );
  });

/** Attaches one catalog resource as local intent; materialization requires reconcile --apply. */
export const attachDocs = Effect.fn("docs.attachDocs")(function* (
  state: StateHandle,
  selector: DocsSelector,
  request: DocsResourceRequest,
) {
  return yield* changeSettings(state, selector, (settings, reader) =>
    Effect.gen(function* () {
      const catalog = yield* reader.catalog;
      const resource = yield* resolveRequest(catalog, request);
      if (findDocsEntry(catalog, resource) === undefined)
        return yield* new DocsError({
          code: "docs-resource-unavailable",
          message: `Choose a healthy declared docs resource from ${inspectCatalog.join(" ")}.`,
          details: { resource },
          next: [inspectCatalog],
        });
      return isAttached(settings, resource) === true
        ? settings
        : { ...settings, attachments: [...settings.attachments, resource] };
    }),
  );
});

/** Removes attachment intent and its writing default while retaining link deletion authority. */
export const detachDocs = Effect.fn("docs.detachDocs")(function* (
  state: StateHandle,
  selector: DocsSelector,
  request: DocsResourceRequest,
) {
  return yield* changeSettings(state, selector, (settings, reader) =>
    Effect.gen(function* () {
      const decoded = yield* resolveRequest(yield* reader.catalog, request);
      const next: DocsProject = {
        ...settings,
        attachments: settings.attachments.filter((entry) => !sameDocsResource(entry, decoded)),
      };
      if (
        next.defaultWritingResource !== undefined &&
        sameDocsResource(next.defaultWritingResource, decoded)
      ) {
        const { defaultWritingResource: _cleared, ...rest } = next;
        return rest;
      }
      return next;
    }),
  );
});

/** Sets local destination or default-writing intent without writing project files. */
export const configureDocs = Effect.fn("docs.configureDocs")(function* (
  state: StateHandle,
  selector: DocsSelector,
  changes: {
    readonly destination?: string;
    readonly defaultWritingResource?: DocsResourceRequest;
    readonly clearDefault?: boolean;
  },
) {
  if (changes.destination !== undefined)
    yield* Schema.decodeUnknownEffect(DocsDestinationSchema)(changes.destination).pipe(
      Effect.mapError(
        (error) => new DocsError({ code: "docs-destination-invalid", message: error.message }),
      ),
    );
  return yield* changeSettings(state, selector, (settings, reader) =>
    Effect.gen(function* () {
      const { defaultWritingResource: _cleared, ...rest } = settings;
      const next: DocsProject = {
        ...(changes.clearDefault === true ? rest : settings),
        ...(changes.destination === undefined ? {} : { destination: changes.destination }),
      };
      if (changes.defaultWritingResource === undefined) return next;
      const resource = yield* resolveRequest(yield* reader.catalog, changes.defaultWritingResource);
      if (isAttached(settings, resource) === false)
        return yield* new DocsError({
          code: "docs-default-not-attached",
          message: "Attach the writing resource before selecting it as the default.",
          details: { resource },
        });
      return { ...next, defaultWritingResource: resource };
    }),
  );
});

const mountState = {
  conflict: "conflict",
  create: "unmounted",
  keep: "mounted",
  remove: "stale",
} as const satisfies Record<MountStatus["action"], typeof DocsMountStateSchema.Type>;

/**
 * Reports the whole docs picture of one project: its attachments, how each is mounted, and the
 * corpus search and serve would read. Coverage is complete only when every attached resource and
 * every selected document loads, so a bad document shows here with its path and cause while its
 * healthy siblings stay counted.
 */
export const inspectDocs = Effect.fn("docs.inspectDocs")(function* (
  state: StateHandle,
  selector: DocsSelector,
) {
  const reader = yield* (yield* DocsHost).read(state);
  const catalog = yield* reader.catalog;
  const { input, setup } = yield* resolveProjectDocsContextFrom(reader, catalog, selector);
  const { destination, defaultWritingResource } = settingsFor(reader, input.project.name);
  const corpus = yield* (yield* ReaderCorpus).loadProject(input);
  const mounts = yield* reader.mountStatus(input.project.name, docsMountRequests);
  const docs: DocsList = {
    project: input.project,
    resources: input.resources,
    issues: corpus.issues,
    documents: corpus.documents.length,
    mounts: mounts.map((mount) => ({
      // The public payload has always named the kind of each mounted resource.
      resource: { kind: "docs", ...mount.resource },
      destinationPath: mount.destinationPath,
      state: mountState[mount.action],
      ...(mount.message === undefined ? {} : { message: mount.message }),
    })),
    settings: {
      ...(destination === undefined ? {} : { destination }),
      ...(defaultWritingResource === undefined ? {} : { defaultWritingResource }),
    },
    ...(setup === undefined ? {} : { setup }),
    complete: corpus.complete && setup === undefined,
  };
  return docs;
});

/** The docs-only sync that mounts a project's attached docs, the fix for a missing mount. */
const mountDocs = (project: string) => [
  "tack",
  "sync",
  "--no-adapters",
  "--project",
  project,
  "--apply",
];

/** A message names one configure command per attached resource; Next offers the first few. */
const mostConfigureHints = 3;

/**
 * Explains an unresolved writing target with the exact command that fixes it: attaching a
 * resource, or choosing one of the attached resources as the default.
 */
const defaultUnset = (settings: DocsProject, catalog: DocsCatalogView) => {
  const project = settings.projectName;
  const configure = settings.attachments.map((resource) => [
    "tack",
    "docs",
    "configure",
    "--project",
    project,
    "--default",
    catalog.reference(resource),
  ]);
  return new DocsError({
    code: "docs-default-unset",
    message:
      configure.length === 0
        ? `Project ${project} has no attached docs resources. Attach one with tack docs attach <name> --project ${project}, then run ${mountDocs(project).join(" ")}.`
        : `Project ${project} has ${configure.length} attached docs resources and no default writing resource. Choose one with ${configure.map((command) => command.join(" ")).join(" or ")}, or pass --name to docs target.`,
    details: { projectName: project, candidates: settings.attachments },
    next: configure.length === 0 ? [mountDocs(project)] : configure.slice(0, mostConfigureHints),
  });
};

/**
 * Returns a safe writing mount only after verifying persisted link ownership and its physical
 * target. Without an explicit resource, the default writing resource is used, or the only
 * attachment when no default is set.
 */
export const resolveDocsTarget = Effect.fn("docs.resolveDocsTarget")(function* (
  state: StateHandle,
  selector: DocsSelector & { readonly resource?: DocsResourceRequest },
) {
  const reader = yield* (yield* DocsHost).read(state);
  const { project, root } = yield* selectDocsProject(reader, selector);
  const settings = settingsFor(reader, project.name);
  const catalog = yield* reader.catalog;
  const [onlyAttachment, ...otherAttachments] = settings.attachments;
  const resource =
    selector.resource === undefined
      ? (settings.defaultWritingResource ??
        (otherAttachments.length === 0 ? onlyAttachment : undefined))
      : yield* resolveRequest(catalog, selector.resource);
  if (resource === undefined) return yield* defaultUnset(settings, catalog);
  if (isAttached(settings, resource) === false)
    return yield* new DocsError({
      code: "docs-resource-not-attached",
      message: "The selected writing resource is not attached to this project.",
      details: { resource },
    });
  const destinationPath = docsDestinationPath(yield* Path.Path, root, settings, resource);
  const evidence = reader.mounts.find(
    (entry) =>
      entry.destinationPath === destinationPath && sameDocsResource(entry.resource, resource),
  );
  const input = projectDocsInput(reader, catalog, project.name, root);
  const current = input.resources.find((entry) => sameDocsResource(entry, resource));
  if (evidence !== undefined)
    yield* reader
      .mountParents(evidence)
      .pipe(
        Effect.mapError(
          (error) => new DocsError({ code: "docs-mount-unavailable", message: error.message }),
        ),
      );
  if (
    evidence === undefined ||
    current === undefined ||
    current.directoryPath !== evidence.sourceDirectoryPath ||
    (yield* reader.mountLinked(evidence)) === false
  )
    return yield* new DocsError({
      code: "docs-mount-unavailable",
      message: `The writing mount is absent, unhealthy, or not managed. Run ${mountDocs(project.name).join(" ")} and resolve conflicts first.`,
      next: [mountDocs(project.name)],
    });
  const target: DocsTarget = {
    projectName: project.name,
    root,
    resource,
    sourceDirectoryPath: evidence.sourceDirectoryPath,
    destinationPath,
  };
  return target;
});
