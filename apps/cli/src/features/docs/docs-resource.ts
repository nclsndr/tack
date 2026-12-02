import {
  type DocsCatalogView,
  type DocsEntryView,
  type DocsProject,
  SourceRegistrationIdSchema,
  type SourceResource,
} from "@tackup/definitions";
import { Effect, type Path, Schema } from "effect";
import { DocsError, sameDocsResource } from "./docs-error.ts";

/** The project-relative directory that holds docs mounts when none is configured. */
const defaultDocsDestination = ".tack/docs";

/** The command that lists the healthy catalog, which a docs error names as its fix. */
export const inspectCatalog = ["tack", "catalog"];

/** The project-relative directory that holds a project's docs mounts. */
export const docsMountDirectory = (settings: Pick<DocsProject, "destination">) =>
  settings.destination ?? defaultDocsDestination;

/** Derives the single mount path of one source-qualified docs resource under a project root. */
export const docsDestinationPath = (
  path: Path.Path,
  root: string,
  settings: Pick<DocsProject, "destination">,
  resource: SourceResource,
) => path.join(root, docsMountDirectory(settings), resource.sourceRegistrationId, resource.name);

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
