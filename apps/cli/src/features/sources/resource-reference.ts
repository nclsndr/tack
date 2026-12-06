import { Effect, Schema } from "effect";
import {
  isSelectableKind,
  selectableKinds,
  type ResourceKind,
} from "../../domain/resources/kinds.ts";
import {
  resourceAddressIdentity,
  type Catalog,
  type CatalogEntry,
  type ResourceAddress,
  type SelectableAddress,
} from "../../domain/sources/catalog-schema.ts";
import { PortableNameSchema, SourceRegistrationIdSchema } from "@tackup/definitions";
import { NextCommandsSchema } from "../../domain/hints/next-commands.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/sources-skill.ts";

/** The command that lists every healthy resource a reference can name. */
const inspectCatalog = ["tack", "catalog"];

/** The command that lists every registered source with its label and registration ID. */
const inspectSources = ["tack", "source"];

/** An operator reference that cannot identify exactly one healthy resource. */
export class ResourceReferenceError extends Schema.TaggedError<ResourceReferenceError>()(
  "ResourceReferenceError",
  {
    code: Schema.Literals([
      "resource-not-found",
      "resource-ambiguous",
      "resource-reference-invalid",
      "source-not-found",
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
const isPortableName = Schema.is(PortableNameSchema);

/** The source facts a reference reads: its registration ID and its label. */
export type ReferenceSource = {
  readonly registration: { readonly id: string };
  readonly label?: string;
  readonly labelOrigin?: string;
};

/** The source facts that give an unhealthy source a name: its health, its label and its folder. */
export type NamedSource = {
  readonly status: "healthy" | "unhealthy";
  readonly label?: string;
  readonly registration: { readonly canonicalPath: string };
};

const directoryName = (canonicalPath: string) =>
  canonicalPath.slice(canonicalPath.lastIndexOf("/") + 1);

/**
 * The sources with a display name for each unhealthy one whose label cannot be read: its directory
 * name, the name its `source-unhealthy` path ends with. A name another source carries, or that
 * several unhealthy sources share, would be ambiguous, so that source keeps its registration ID.
 */
export const namedSources = <Source extends NamedSource>(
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

/**
 * The index every reference is printed from and read against: the catalog with each unhealthy
 * source under the name {@link namedSources} gives it. A view and a command that reads a reference
 * both take it from here, so every source name Tack prints is one it reads back.
 */
export const withNamedSources = <Index extends { readonly sources?: ReadonlyArray<NamedSource> }>(
  index: Index,
): Index =>
  index.sources === undefined ? index : { ...index, sources: namedSources(index.sources) };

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

/** A resource's exact identity, as every reference function reads it. */
type AddressFacts = {
  readonly kind: string;
  readonly name: string;
  readonly sourceRegistrationId: string;
};

/**
 * Names a resource without a qualifier only when its kind and name are unique, and with the source
 * qualifier otherwise. An address whose source has no matching resource keeps its qualifier, since
 * the bare name would point at another resource. A skill Tack generates takes a name no source
 * skill may take, so its name alone names it.
 */
export const referenceFor = (index: ReferenceIndex, address: AddressFacts): string => {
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
  address: AddressFacts,
): string => pickReference((id) => sourceQualifier(index, id), address);

/**
 * A `source:kind:name` reference whose source part `qualifier` names, such as the registration ID
 * where a message must stay stable.
 */
export const pickReference = (
  qualifier: (sourceRegistrationId: string) => string,
  address: AddressFacts,
): string => `${qualifier(address.sourceRegistrationId)}:${address.kind}:${address.name}`;

/**
 * The reference a listing prints for an agent to copy: a selectable resource as `tack pick` reads
 * it, `source:kind:name`, and any other resource by its shortest reference.
 */
export const listedReference = (
  index: ReferenceIndex,
  address: AddressFacts & { readonly kind: ResourceKind },
): string =>
  isSelectableKind(address.kind) ? pickReferenceFor(index, address) : referenceFor(index, address);

const disjunction = new Intl.ListFormat("en", { type: "disjunction" });

/** The kinds a pick reference may name, as a reader says them: `skill, command, or agent`. */
export const selectableKindChoice = disjunction.format(selectableKinds);

/** The three parts of a pick reference, each read by its position. */
type PickReference = Pick<SelectableAddress, "kind" | "name"> & { readonly source: string };

/**
 * Splits `source:kind:name` into exactly three parts. The source is a label or a registration ID,
 * the kind is a selectable kind, and the name is a portable name. Neither a label nor a name may
 * hold a `:`, so a reference with another part names nothing and is refused here.
 */
const pickReferenceParts = (reference: string): PickReference | undefined => {
  const [source, kindWord, name, ...rest] = reference.split(":");
  const kind = selectableKinds.find((candidate) => candidate === kindWord);
  return rest.length === 0 &&
    (isPortableName(source) || isRegistrationId(source)) &&
    kind !== undefined &&
    isPortableName(name)
    ? { source, kind, name }
    : undefined;
};

/**
 * The failure of a reference that is not `source:kind:name`. It teaches the form, and names the
 * references `meant` that the reader most likely wanted.
 */
const invalidReference = (reference: string, meant: ReadonlyArray<string>) =>
  new ResourceReferenceError({
    code: "resource-reference-invalid",
    message: `${reference} is not a resource reference. Write source:kind:name, where kind is ${selectableKindChoice}, such as tools:skill:review.${meant.length === 0 ? "" : ` Did you mean ${disjunction.format(meant)}?`} Run ${inspectCatalog.join(" ")} to list each resource's reference.`,
    candidates: meant,
    next: [inspectCatalog],
  });

/** Reads `source:kind:name` by position, and refuses any other form with the form as its lesson. */
export const parsePickReference = (
  reference: string,
): Effect.Effect<PickReference, ResourceReferenceError> => {
  const parts = pickReferenceParts(reference);
  return parts === undefined ? Effect.fail(invalidReference(reference, [])) : Effect.succeed(parts);
};

/** The failure of a source part that is neither a registered label nor a registration ID. */
const sourceNotFound = (source: string) =>
  new ResourceReferenceError({
    code: "source-not-found",
    message: `No registered source is named ${source}. Run ${inspectSources.join(" ")} to list each source's label and registration ID.`,
    candidates: [],
    next: [inspectSources],
  });

/**
 * The one registration a reference's source part names: the source with that label, the skills
 * Tack generates for `generated` as {@link sourceQualifier} prints them, or the registration ID
 * itself. A label several registrations share is refused, since the reference would guess, and so
 * is a word that names no registered source.
 */
export const sourceIdOf = (
  index: { readonly sources?: ReadonlyArray<ReferenceSource> },
  source: string,
): Effect.Effect<string, ResourceReferenceError> => {
  const labelled = (index.sources ?? []).filter((item) => item.label === source);
  const [only, ...others] = labelled;
  if (others.length > 0)
    return Effect.fail(
      new ResourceReferenceError({
        code: "source-label-ambiguous",
        message: `Source label ${source} belongs to several registrations. Use one registration ID.`,
        candidates: labelled.map((item) => item.registration.id),
      }),
    );
  if (only !== undefined) return Effect.succeed(only.registration.id);
  if (source === generatedLabel) return Effect.succeed(generatedSkillRegistrationId);
  return isRegistrationId(source) ? Effect.succeed(source) : Effect.fail(sourceNotFound(source));
};

/**
 * The references among `known` that a reference Tack cannot read most likely meant: each skill or
 * command named by its last part, from the source its first part names when it has several parts.
 * An old `source:name` or bare `name` so finds the `source:kind:name` of each resource it named.
 */
const meantReferences = (
  index: { readonly sources?: ReadonlyArray<ReferenceSource> },
  known: ReadonlyArray<AddressFacts & { readonly kind: ResourceKind }>,
  reference: string,
): ReadonlyArray<string> => {
  const parts = reference.split(":");
  const name = parts.at(-1);
  const source = parts.length > 1 ? parts[0] : undefined;
  return known
    .filter(
      (address) =>
        isSelectableKind(address.kind) &&
        address.name === name &&
        (source === undefined ||
          source === address.sourceRegistrationId ||
          source === sourceQualifier(index, address.sourceRegistrationId)),
    )
    .map((address) => pickReferenceFor(index, address));
};

/**
 * The exact address a `source:kind:name` reference names, its source part read against `index`.
 * Nothing is looked up beyond the source, so it serves a new pick and a stored one alike. A
 * reference of another form is refused with the references among `known` it most likely meant.
 */
export const readPickReference = (
  index: { readonly sources?: ReadonlyArray<ReferenceSource> },
  known: ReadonlyArray<AddressFacts & { readonly kind: ResourceKind }>,
  reference: string,
): Effect.Effect<SelectableAddress, ResourceReferenceError> => {
  const parts = pickReferenceParts(reference);
  if (parts === undefined)
    return Effect.fail(invalidReference(reference, meantReferences(index, known, reference)));
  return sourceIdOf(index, parts.source).pipe(
    Effect.map((sourceRegistrationId) => ({
      kind: parts.kind,
      name: parts.name,
      sourceRegistrationId,
    })),
  );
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
 * Resolves a `source:kind:name` reference to the one healthy resource it names. Each part is
 * mandatory, so the reference never guesses between sources or kinds.
 */
export const resolvePickReference = Effect.fnUntraced(function* (
  index: {
    readonly entries: ReadonlyArray<{
      readonly address: Pick<ResourceAddress, "kind" | "name" | "sourceRegistrationId">;
    }>;
    readonly sources?: ReadonlyArray<ReferenceSource>;
  },
  reference: string,
) {
  const addresses = index.entries.map((entry) => entry.address);
  const address = yield* readPickReference(index, addresses, reference);
  const identity = resourceAddressIdentity(address);
  return addresses.some((candidate) => resourceAddressIdentity(candidate) === identity)
    ? address
    : yield* notFound(reference);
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
  const sourceId = qualified ? yield* sourceIdOf(catalog, prefix) : undefined;
  const candidates = catalog.entries.filter(
    (entry) =>
      kinds.includes(entry.address.kind) &&
      entry.address.name === name &&
      (sourceId === undefined || entry.sourceRegistrationId === sourceId),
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
