import { type ExtensionId, ExtensionIdSchema, extensionIds } from "@tackup/definitions";
import { Schema } from "effect";
import { type ResourceKind, ResourceKindSchema, resourceKinds } from "../resources/kinds.ts";

/**
 * An extension that is off on this machine while registered, healthy sources declare resources of
 * a kind it owns: the sources, by label (or registration ID without one), and the `tack.yaml` keys
 * of those kinds, both sorted.
 */
export type ExtensionNeed = {
  readonly extension: ExtensionId;
  readonly sources: ReadonlyArray<string>;
  readonly kinds: ReadonlyArray<string>;
};

const sorted = (values: Iterable<string>) => [...new Set(values)].sort();

/** Whether Tack uses resources of `kind` on this machine: the core's always, an extension's while it is on. */
export const kindIsOn = (kind: ResourceKind, enabled: ReadonlyArray<ExtensionId> | undefined) => {
  const owner = resourceKinds[kind].owner;
  return owner === "core" || enabled?.includes(owner) === true;
};

/** One kind a source declares resources of, the source named by its label or registration ID. */
export type DeclaredKind = { readonly source: string; readonly kind: ResourceKind };

/**
 * The need of each off extension: the declared kinds it owns, and the sources that declare them. An
 * extension that is on, or whose kinds nobody declares, needs nothing.
 */
export const extensionNeedsOf = (
  declared: ReadonlyArray<DeclaredKind>,
  enabled: ReadonlyArray<ExtensionId>,
): ReadonlyArray<ExtensionNeed> =>
  extensionIds.flatMap((extension) => {
    if (enabled.includes(extension) === true) return [];
    const owned = declared.filter(({ kind }) => resourceKinds[kind].owner === extension);
    return owned.length === 0
      ? []
      : [
          {
            extension,
            sources: sorted(owned.map(({ source }) => source)),
            kinds: sorted(owned.map(({ kind }) => resourceKinds[kind].declarationKey)),
          },
        ];
  });

/**
 * The inferred need of each off extension from a catalog's healthy sources and their labels, and
 * from the resources `also` names, which a preview would register.
 */
export const extensionNeeds = (
  catalog: {
    readonly entries: ReadonlyArray<{
      readonly address: { readonly kind: ResourceKind; readonly sourceRegistrationId: string };
    }>;
    readonly sources?: ReadonlyArray<{
      readonly registration: { readonly id: string };
      readonly label?: string;
    }>;
  },
  enabled: ReadonlyArray<ExtensionId>,
  also: ReadonlyArray<DeclaredKind> = [],
): ReadonlyArray<ExtensionNeed> => {
  const labelOf = (id: string) =>
    catalog.sources?.find((source) => source.registration.id === id)?.label ?? id;
  return extensionNeedsOf(
    [
      ...catalog.entries.map((entry) => ({
        source: labelOf(entry.address.sourceRegistrationId),
        kind: entry.address.kind,
      })),
      ...also,
    ],
    enabled,
  );
};

/** The need of each off extension for one source, from the resources its check counted. */
export const sourceExtensionNeeds = (
  source: string,
  counts: Readonly<Record<ResourceKind, number>>,
  enabled: ReadonlyArray<ExtensionId>,
): ReadonlyArray<ExtensionNeed> =>
  extensionNeedsOf(
    ResourceKindSchema.literals.flatMap((kind) => (counts[kind] > 0 ? [{ source, kind }] : [])),
    enabled,
  );

/** Says what registered sources declare for an extension that is off, and how to turn it on. */
export const extensionNeedText = (need: ExtensionNeed) =>
  `${need.sources.length === 1 ? "Source" : "Sources"} ${need.sources.join(", ")} ${
    need.sources.length === 1 ? "declares" : "declare"
  } ${need.kinds.join(" and ")}, which the ${need.extension} extension handles, and it is off on this machine. Run tack extension enable ${need.extension} to use them.`;

/** One extension that is off while registered sources need it, as `tack init` reports it. */
export const ExtensionNeededSchema = Schema.Struct({
  extension: ExtensionIdSchema,
  sources: Schema.Array(Schema.String).annotate({
    description: "The healthy registered sources that declare its kinds, by label.",
  }),
  kinds: Schema.Array(Schema.String).annotate({
    description: "The tack.yaml keys of the kinds they declare, such as docs.",
  }),
  command: Schema.Array(Schema.String).annotate({
    description: "The command that turns the extension on, as argv.",
  }),
});

/** A need as `tack init` reports it, with the command that turns the extension on. */
export const extensionNeededPayload = (need: ExtensionNeed): typeof ExtensionNeededSchema.Type => ({
  extension: need.extension,
  sources: need.sources,
  kinds: need.kinds,
  command: ["tack", "extension", "enable", need.extension],
});
