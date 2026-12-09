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
 * no mount path: its source has no label, or another attached resource takes the same path.
 */
export type DocsMountPath = { readonly resource: SourceResource } & (
  | { readonly _tag: "mount"; readonly segments: ReadonlyArray<string> }
  | { readonly _tag: "unlabeled" }
  | {
      readonly _tag: "clash";
      readonly segments: ReadonlyArray<string>;
      /** The other attached resources at the same path. */
      readonly others: ReadonlyArray<SourceResource>;
    }
);

/**
 * The mount path of each of a project's attached docs resources: its source label and its name
 * under the docs destination, the same on every machine. Two resources whose labels and names
 * match would share a path, so each of them is a clash rather than either taking it.
 */
export const docsMountPaths = (
  settings: Pick<DocsProject, "destination" | "attachments">,
  labels: ReadonlyArray<LabelledSource>,
): ReadonlyArray<DocsMountPath> =>
  settings.attachments.map((resource) => docsMountPathOf(settings, labels, resource));

/**
 * The mount path of one docs resource among a project's attachments, whether it is attached yet
 * or not: a clash with any attached resource at the same path.
 */
export const docsMountPathOf = (
  settings: Pick<DocsProject, "destination" | "attachments">,
  labels: ReadonlyArray<LabelledSource>,
  resource: SourceResource,
): DocsMountPath => {
  const labelOf = (of: SourceResource) =>
    labels.find((entry) => entry.sourceRegistrationId === of.sourceRegistrationId)?.label;
  const label = labelOf(resource);
  if (label === undefined) return { _tag: "unlabeled", resource };
  const segments = [docsMountDirectory(settings), label, resource.name];
  const others = settings.attachments.filter(
    (other) =>
      other.name === resource.name &&
      labelOf(other) === label &&
      sameDocsResource(other, resource) === false,
  );
  return others.length === 0
    ? { _tag: "mount", resource, segments }
    : { _tag: "clash", resource, segments, others };
};

/** A mount's path from the project root, as one `/`-separated string. */
export const mountPathOf = (mount: { readonly segments: ReadonlyArray<string> }) =>
  mount.segments.join("/");

/** Why one attached docs resource has no mount path, as the docs error that refuses it. */
export const unmountableDocs = (mount: Exclude<DocsMountPath, { readonly _tag: "mount" }>) =>
  mount._tag === "clash"
    ? new DocsError({
        code: "docs-mount-path-clash",
        message: `Docs resource ${mount.resource.name} of the sources ${[mount.resource, ...mount.others].map((resource) => resource.sourceRegistrationId).join(" and ")} would mount at the same path, ${mountPathOf(mount)}, as their sources share a label. Remove a duplicate source with tack source remove, or give one source another name in its tack.yaml.`,
        details: { resource: mount.resource, others: mount.others, path: mountPathOf(mount) },
        next: [["tack", "source"]],
      })
    : new DocsError({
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
 * Resolves a docs reference to a source-qualified identity without guessing on a clash.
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
  if (matchingLabels.length > 1)
    return yield* new DocsError({
      code: "docs-source-label-ambiguous",
      message: `Source label ${String(prefix)} matches several registrations: ${matchingLabels.map((source) => source.sourceRegistrationId).join(", ")}. Use a registration ID.`,
      details: { candidates: matchingLabels.map((source) => source.sourceRegistrationId) },
    });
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
