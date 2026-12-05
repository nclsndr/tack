import type { SourceInspection } from "../../domain/sources/source-inspection.ts";
import { Effect, Schema } from "effect";
import { selectableKinds, type ResourceKind } from "../../domain/resources/kinds.ts";
import type { Catalog, CatalogEntry } from "../../domain/sources/catalog-schema.ts";
import { SourceRegistrationIdSchema } from "@tackup/definitions";
import { NextCommandsSchema } from "../../domain/hints/next-commands.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/sources-skill.ts";

/** The command that lists every healthy resource a reference can name. */
const inspectCatalog = ["tack", "catalog"];

/** An operator reference that cannot identify exactly one healthy resource. */
export class ResourceReferenceError extends Schema.TaggedError<ResourceReferenceError>()(
  "ResourceReferenceError",
  {
    code: Schema.Literals([
      "resource-not-found",
      "resource-ambiguous",
      "resource-reference-invalid",
      "source-label-ambiguous",
      "builtin-skill-locked",
    ]),
    message: Schema.String,
    candidates: Schema.Array(Schema.String),
    /** The commands the message names as the fix, as data the envelope's `next` is filled from. */
    next: Schema.optionalKey(NextCommandsSchema),
  },
) {}

const isRegistrationId = Schema.is(SourceRegistrationIdSchema);

/** The source facts a reference reads: its registration ID and its label. */
export type ReferenceSource = {
  readonly registration: { readonly id: string };
  readonly label?: string;
  readonly labelOrigin?: string;
};

const directoryName = (canonicalPath: string) =>
  canonicalPath.slice(canonicalPath.lastIndexOf("/") + 1);

/**
 * The sources with a display name for each unhealthy one whose label cannot be read: its directory
 * name, the name its `source-unhealthy` path ends with. A name another source carries, or that
 * several unhealthy sources share, would be ambiguous, so that source keeps its registration ID.
 */
export const namedSources = <Source extends SourceInspection>(
  sources: ReadonlyArray<Source>,
): ReadonlyArray<Source> => {
  const unnamed = (source: Source) => source.status === "unhealthy" && source.label === undefined;
  const nameOf = (source: Source) =>
    unnamed(source) ? directoryName(source.registration.canonicalPath) : source.label;
  return sources.map((source) => {
    const name = directoryName(source.registration.canonicalPath);
    return unnamed(source) && sources.filter((other) => nameOf(other) === name).length === 1
      ? { ...source, label: name, labelOrigin: "derived" }
      : source;
  });
};

/** The label that qualifies a skill Tack generates, which no registered source has. */
const generatedLabel = "generated";

/** Uses an unambiguous source label when available, otherwise the stable registration ID. */
export const sourceQualifier = (
  catalog: { readonly sources?: ReadonlyArray<ReferenceSource> },
  sourceId: string,
): string => {
  if (sourceId === generatedSkillRegistrationId) return generatedLabel;
  const source = catalog.sources?.find((item) => item.registration.id === sourceId);
  return source?.labelOrigin === "clashing" ? sourceId : (source?.label ?? sourceId);
};

/** What a reference needs from a catalog: the resources and the sources that label them. */
export type ReferenceIndex = {
  readonly entries: ReadonlyArray<{
    readonly address: { readonly kind: string; readonly name: string };
    readonly sourceRegistrationId: string;
  }>;
  readonly sources?: ReadonlyArray<ReferenceSource>;
};

/**
 * Names a resource without a qualifier only when its kind and name are unique, and with the source
 * qualifier otherwise. An address whose source has no matching resource keeps its qualifier, since
 * the bare name would point at another resource. A skill Tack generates takes a name no source
 * skill may take, so its name alone names it.
 */
export const referenceFor = (
  index: ReferenceIndex,
  address: { readonly kind: string; readonly name: string; readonly sourceRegistrationId: string },
): string => {
  if (address.sourceRegistrationId === generatedSkillRegistrationId) return address.name;
  const matches = index.entries.filter(
    (candidate) =>
      candidate.address.kind === address.kind && candidate.address.name === address.name,
  );
  return matches.length === 1 && matches[0]?.sourceRegistrationId === address.sourceRegistrationId
    ? address.name
    : `${sourceQualifier(index, address.sourceRegistrationId)}:${address.name}`;
};

/** Names a catalog resource by its shortest unambiguous reference. */
export const shortestReference = (
  catalog: Pick<Catalog, "entries" | "sources">,
  entry: CatalogEntry,
): string =>
  referenceFor(catalog, {
    kind: entry.address.kind,
    name: entry.address.name,
    sourceRegistrationId: entry.sourceRegistrationId,
  });

/**
 * The reference `tack pick` reads and every pick command Tack prints: `source:kind:name`, such as
 * `tools:skill:review`. The source is the label when it names the source unambiguously, otherwise
 * the registration ID.
 */
export const pickReferenceFor = (
  index: { readonly sources?: ReadonlyArray<ReferenceSource> },
  address: { readonly kind: string; readonly name: string; readonly sourceRegistrationId: string },
): string => pickReference((id) => sourceQualifier(index, id), address);

/**
 * A `source:kind:name` reference whose source part `qualifier` names, such as the registration ID
 * where a message must stay stable.
 */
export const pickReference = (
  qualifier: (sourceRegistrationId: string) => string,
  address: { readonly kind: string; readonly name: string; readonly sourceRegistrationId: string },
): string => `${qualifier(address.sourceRegistrationId)}:${address.kind}:${address.name}`;

/**
 * The reference a listing prints for an agent to copy: a selectable resource as `tack pick` reads
 * it, `source:kind:name`, and any other resource by its shortest reference.
 */
export const listedReference = (
  index: ReferenceIndex,
  address: { readonly kind: string; readonly name: string; readonly sourceRegistrationId: string },
): string =>
  selectableKinds.some((kind) => kind === address.kind)
    ? pickReferenceFor(index, address)
    : referenceFor(index, address);

/** The kinds a reference may name, as a reader says them: `skill or command`. */
export const kindChoice = (kinds: ReadonlyArray<string>): string =>
  kinds.length < 2 ? kinds.join("") : `${kinds.slice(0, -1).join(", ")} or ${kinds.at(-1) ?? ""}`;

/** The three parts of a pick reference, each read by its position. */
export type PickReference = {
  readonly source: string;
  readonly kind: ResourceKind;
  readonly name: string;
};

/**
 * Splits `source:kind:name` by position: the source ends at the first `:`, the kind at the second,
 * and the name is the rest, which keeps any `:` it holds. A reference with fewer parts,
 * an empty part or a kind outside `kinds` is refused, and the error teaches the form.
 */
export const parsePickReference = (
  reference: string,
  kinds: ReadonlyArray<ResourceKind>,
): Effect.Effect<PickReference, ResourceReferenceError> => {
  const first = reference.indexOf(":");
  const second = first < 0 ? -1 : reference.indexOf(":", first + 1);
  const source = reference.slice(0, first);
  const kind = kinds.find((candidate) => candidate === reference.slice(first + 1, second));
  const name = reference.slice(second + 1);
  if (second >= 0 && source !== "" && kind !== undefined && name !== "")
    return Effect.succeed({ source, kind, name });
  return Effect.fail(
    new ResourceReferenceError({
      code: "resource-reference-invalid",
      message: `${reference} is not a resource reference. Write source:kind:name, where kind is ${kindChoice(kinds)}, such as tools:skill:review. Run ${inspectCatalog.join(" ")} to list each resource's reference.`,
      candidates: [],
      next: [inspectCatalog],
    }),
  );
};

/**
 * The registration IDs a reference's source part names: the ID itself, or every source with that
 * label. A label several registrations share is refused, since the reference would guess.
 */
export const sourceIdsOf = (
  catalog: { readonly sources?: ReadonlyArray<ReferenceSource> },
  source: string,
): Effect.Effect<ReadonlyArray<string>, ResourceReferenceError> => {
  const labelled = (catalog.sources ?? []).filter((item) => item.label === source);
  if (labelled.length === 0 && isRegistrationId(source)) return Effect.succeed([source]);
  return labelled.length > 1
    ? Effect.fail(
        new ResourceReferenceError({
          code: "source-label-ambiguous",
          message: `Source label ${source} belongs to several registrations. Use one registration ID.`,
          candidates: labelled.map((item) => item.registration.id),
        }),
      )
    : Effect.succeed(labelled.map((item) => item.registration.id));
};

/** The failure of a reference that names no healthy resource, with the catalog as its fix. */
const notFound = (reference: string) =>
  new ResourceReferenceError({
    code: "resource-not-found",
    message: `No healthy resource matches ${reference}. Run ${inspectCatalog.join(" ")} to inspect available resources.`,
    candidates: [],
    next: [inspectCatalog],
  });

/**
 * Resolves a `source:kind:name` reference to the one healthy resource of `kinds` it names. Each
 * part is mandatory, so the reference never guesses between sources or kinds.
 */
export const resolvePickReference = Effect.fnUntraced(function* <
  Entry extends {
    readonly address: { readonly kind: ResourceKind; readonly name: string };
    readonly sourceRegistrationId: string;
  },
>(
  catalog: {
    readonly entries: ReadonlyArray<Entry>;
    readonly sources?: ReadonlyArray<ReferenceSource>;
  },
  reference: string,
  kinds: ReadonlyArray<ResourceKind>,
) {
  const { source, kind, name } = yield* parsePickReference(reference, kinds);
  const sourceIds = yield* sourceIdsOf(catalog, source);
  const entry = catalog.entries.find(
    (candidate) =>
      candidate.address.kind === kind &&
      candidate.address.name === name &&
      sourceIds.includes(candidate.sourceRegistrationId),
  );
  return entry ?? (yield* notFound(reference));
});

/**
 * Resolves a name, a label-qualified name, or an ID-qualified name without guessing, as
 * `tack script run` reads it. A failure suggests `command` for each candidate, followed by `flags`
 * so that a suggestion keeps the target the operator chose, such as `--project demo`.
 */
export const resolveResourceReference = Effect.fnUntraced(function* <
  Entry extends {
    readonly address: { readonly kind: ResourceKind; readonly name: string };
    readonly sourceRegistrationId: string;
  },
>(
  catalog: {
    readonly entries: ReadonlyArray<Entry>;
    readonly sources?: ReadonlyArray<ReferenceSource>;
  },
  reference: string,
  kinds: ReadonlyArray<ResourceKind>,
  command: string,
  flags: ReadonlyArray<string> = [],
) {
  const colon = reference.indexOf(":");
  const prefix = colon < 0 ? undefined : reference.slice(0, colon);
  const matchingSources =
    prefix === undefined ? [] : (catalog.sources ?? []).filter((item) => item.label === prefix);
  const qualified =
    prefix !== undefined && (isRegistrationId(prefix) || matchingSources.length > 0);
  const name = qualified ? reference.slice(colon + 1) : reference;
  const sourceIds = qualified ? yield* sourceIdsOf(catalog, prefix) : undefined;
  const candidates = catalog.entries.filter(
    (entry) =>
      kinds.includes(entry.address.kind) &&
      entry.address.name === name &&
      (sourceIds === undefined || sourceIds.includes(entry.sourceRegistrationId)),
  );
  const [only] = candidates;
  if (only !== undefined && candidates.length === 1) return only;
  if (candidates.length === 0) return yield* notFound(reference);
  const commands = candidates.map(
    (entry) =>
      `${command} ${sourceQualifier(catalog, entry.sourceRegistrationId)}:${entry.address.name}${flags.map((flag) => ` ${flag}`).join("")}`,
  );
  return yield* new ResourceReferenceError({
    code: "resource-ambiguous",
    message: `${reference} matches several resources. Use ${commands.join(" or ")}.`,
    candidates: commands,
  });
});
