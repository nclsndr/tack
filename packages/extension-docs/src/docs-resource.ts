import {
  type DocsCatalogView,
  type DocsEntryView,
  type DocsProject,
  type LabelledSource,
  SourceRegistrationIdSchema,
  type SourceResource,
} from "@tackup/definitions";
import { Effect, Schema } from "effect";
import { DocsError, sameDocsResource } from "./docs-error.ts";

/** The project-relative directory that holds docs mounts when none is configured. */
const defaultDocsDestination = ".tack/docs";

/** The command that lists the healthy catalog, which a docs error names as its fix. */
export const inspectCatalog = ["tack", "catalog"];

/** The project-relative directory that holds a project's docs mounts. */
export const docsMountDirectory = (settings: Pick<DocsProject, "destination">) =>
  settings.destination ?? defaultDocsDestination;

/**
 * Where one attached docs resource mounts, as path segments from the project root, or why it has
 * no mount path: its source has no label. A label names one source alone, so no two resources of
 * a project share a path.
 */
export type DocsMountPath = { readonly resource: SourceResource } & (
  | { readonly _tag: "mount"; readonly segments: ReadonlyArray<string> }
  | { readonly _tag: "unlabeled" }
);

/**
 * The mount path of each of a project's attached docs resources: its source label and its name
 * under the docs destination, the same on every machine.
 */
export const docsMountPaths = (
  settings: Pick<DocsProject, "destination" | "attachments">,
  labels: ReadonlyArray<LabelledSource>,
): ReadonlyArray<DocsMountPath> =>
  settings.attachments.map((resource) => docsMountPathOf(settings, labels, resource));

/** The mount path of one docs resource of a project, whether it is attached yet or not. */
export const docsMountPathOf = (
  settings: Pick<DocsProject, "destination" | "attachments">,
  labels: ReadonlyArray<LabelledSource>,
  resource: SourceResource,
): DocsMountPath => {
  const label = labels.find(
    (entry) => entry.sourceRegistrationId === resource.sourceRegistrationId,
  )?.label;
  return label === undefined
    ? { _tag: "unlabeled", resource }
    : { _tag: "mount", resource, segments: [docsMountDirectory(settings), label, resource.name] };
};

/** A mount's path from the project root, as one `/`-separated string. */
export const mountPathOf = (mount: { readonly segments: ReadonlyArray<string> }) =>
  mount.segments.join("/");

/** Why one attached docs resource has no mount path, as the docs error that refuses it. */
export const unmountableDocs = (mount: Exclude<DocsMountPath, { readonly _tag: "mount" }>) =>
  new DocsError({
    code: "docs-source-unlabeled",
    message: `The source of docs resource ${mount.resource.name} has no usable label, so the resource has no mount path. Give the source another name in its tack.yaml; tack source says why its label is refused.`,
    details: { resource: mount.resource },
    next: [["tack", "source"]],
  });

/** Finds the healthy catalog entry for one source-qualified docs identity. */
export const findDocsEntry = (
  catalog: Pick<DocsCatalogView, "entries">,
  resource: SourceResource,
): DocsEntryView | undefined => catalog.entries.find((entry) => sameDocsResource(entry, resource));

const isRegistrationIdOf = Schema.is(SourceRegistrationIdSchema);

/**
 * Resolves a docs reference to a source-qualified identity. A label names one source alone: of the
 * sources that declare it, only the first in the state carries it.
 */
export const resolveDocsResource = Effect.fnUntraced(function* (
  catalog: DocsCatalogView,
  reference: string,
) {
  const separator = reference.indexOf(":");
  const prefix = separator < 0 ? undefined : reference.slice(0, separator);
  const matchingLabels =
    prefix === undefined ? [] : catalog.labels.filter((source) => source.label === prefix);
  const name = prefix === undefined ? reference : reference.slice(separator + 1);
  const isRegistrationId = prefix !== undefined && isRegistrationIdOf(prefix);
  if (prefix !== undefined && isRegistrationId === false && matchingLabels.length === 0)
    return yield* new DocsError({
      code: "docs-source-not-registered",
      message: `No registered source has label ${String(prefix)}. Run tack source list, then use a source label or registration ID.`,
      details: { source: prefix },
    });
  const sourceRegistrationId =
    prefix === undefined
      ? undefined
      : isRegistrationId === true
        ? prefix
        : matchingLabels[0]?.sourceRegistrationId;
  if (sourceRegistrationId !== undefined) return { sourceRegistrationId, name };
  const candidates = catalog.entries.filter((entry) => entry.name === name);
  const [only, ...others] = candidates;
  if (only === undefined)
    return yield* new DocsError({
      code: "docs-resource-unavailable",
      message: `No healthy registered source declares docs resource ${name}. Choose one from ${inspectCatalog.join(" ")} or qualify it with a registration ID.`,
      details: { name },
      next: [inspectCatalog],
    });
  if (others.length > 0)
    return yield* new DocsError({
      code: "docs-resource-ambiguous",
      message: `${candidates.length} registered sources declare docs resource ${name}. Use ${candidates.map((entry) => `tack docs attach ${catalog.qualifier(entry.sourceRegistrationId)}:${name}`).join(" or ")}.`,
      details: {
        name,
        candidates: candidates.map((entry) => ({
          name: entry.name,
          sourceRegistrationId: entry.sourceRegistrationId,
          sourcePath: entry.sourcePath,
        })),
      },
    });
  return { sourceRegistrationId: only.sourceRegistrationId, name };
});
