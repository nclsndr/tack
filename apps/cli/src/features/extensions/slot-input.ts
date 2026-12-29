import type { DeclaredEntry, ExtensionId, KindEntry, SlotProject } from "@tackup/definitions";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import type { Catalog, CatalogEntry } from "../../domain/sources/catalog-schema.ts";
import { fixedResourcesOf, layeredResourcesOf } from "../../domain/state/state-intent.ts";
import type { State } from "../../domain/state/state-schema.ts";

/** One project as an extension's slots read it: its roots, its slice and what profiles give it. */
export const slotProjectOf = <Id extends ExtensionId>(
  state: State,
  layers: ReadonlyArray<ResolvedProfileLayer>,
  id: Id,
  project: State["data"]["projects"][number],
): SlotProject<Id> => ({
  name: project.name,
  roots: project.roots,
  slice: project.extensions?.[id],
  fixed: fixedResourcesOf(state, project.name, id),
  layered: layeredResourcesOf(layers, project.name, id),
});

/** The healthy catalog entries of the kinds one extension owns, in catalog order. */
export const kindEntriesOf = (catalog: Catalog, id: ExtensionId): ReadonlyArray<KindEntry> =>
  catalog.entries
    .filter((entry) => resourceKinds[entry.address.kind].owner === id)
    .map((entry) => declaredEntryOf(entry));

/** A catalog entry as an extension's slots read it, with the source that declares it. */
export const declaredEntryOf = (
  entry: Pick<CatalogEntry, "sourceRegistrationId" | "directoryPath" | "sourcePath"> & {
    readonly address: Pick<CatalogEntry["address"], "kind" | "name">;
    readonly readerConfig?: DeclaredEntry["readerConfig"];
  },
): DeclaredEntry => ({
  kind: entry.address.kind,
  sourceRegistrationId: entry.sourceRegistrationId,
  name: entry.address.name,
  directoryPath: entry.directoryPath,
  sourcePath: entry.sourcePath,
  readerConfig: entry.readerConfig,
});
