import { Schema } from "effect";
import { PortableNameSchema, SourceRegistrationIdSchema } from "@tackup/definitions";
import { generatedSkillRegistrationId } from "../generated/generated-skill.ts";
import { usableLabelOf } from "../sources/source-inspection.ts";

const registrationIdShape = Schema.is(SourceRegistrationIdSchema);

/**
 * Whether a word is a source registration ID, which a reference may name but a source file never.
 * A plain boolean: an ID is a string, so a type guard would leave nothing in its false branch.
 */
export const isRegistrationId = (word: unknown): boolean => registrationIdShape(word);
const isPortableName = Schema.is(PortableNameSchema);

/** The three parts of a `source:kind:name` reference, each read by its position. */
export type ResourceReferenceParts<Kind extends string> = {
  readonly source: string;
  readonly kind: Kind;
  readonly name: string;
};

/** Writes the parts of a reference back as one `source:kind:name`, as a dependency edge reads. */
export const referenceOfParts = ({ source, kind, name }: ResourceReferenceParts<string>) =>
  `${source}:${kind}:${name}`;

/**
 * The repair of an edge whose label no source carries while `own`, the label of the requester's
 * source, holds its kind and name: the edge may still name the source's old label.
 */
export const renamedEdgeRepair = (own: string, edge: ResourceReferenceParts<string>) =>
  `If ${own} was named ${edge.source} before, write ${referenceOfParts({ ...edge, source: own })}; otherwise add ${edge.source} to depends-on in the tack.yaml of ${own}.`;

/**
 * Splits `source:kind:name` into exactly three parts: the source is a label or a registration ID,
 * the kind one of `kinds`, and the name a portable name. Neither a label nor a name may hold a `:`,
 * so a reference with another part names nothing and is refused here. `tack pick`, profile members
 * and every reader of a reference share it.
 */
export const resourceReferenceParts = <Kind extends string>(
  reference: string,
  kinds: ReadonlyArray<Kind>,
): ResourceReferenceParts<Kind> | undefined => {
  const [source, kindWord, name, ...rest] = reference.split(":");
  const kind = kinds.find((candidate) => candidate === kindWord);
  return rest.length === 0 &&
    source !== undefined &&
    (isPortableName(source) || isRegistrationId(source)) &&
    kind !== undefined &&
    isPortableName(name)
    ? { source, kind, name }
    : undefined;
};

/** The source facts a reference reads: its registration ID and its label. */
export type ReferenceSource = {
  readonly registration: { readonly id: string };
  readonly label?: string;
  readonly labelOrigin?: string;
};

/** A resource's exact identity, as every reference function reads it. */
export type AddressFacts = {
  readonly kind: string;
  readonly name: string;
  readonly sourceRegistrationId: string;
};

/** The label that qualifies a skill Tack generates, which no registered source has. */
export const generatedLabel = "generated";

/** Uses an unambiguous source label when available, otherwise the stable registration ID. */
export const sourceQualifier = (
  catalog: { readonly sources?: ReadonlyArray<ReferenceSource> },
  sourceId: string,
): string => {
  if (sourceId === generatedSkillRegistrationId) return generatedLabel;
  const source = catalog.sources?.find((item) => item.registration.id === sourceId);
  return (source === undefined ? undefined : usableLabelOf(source)) ?? sourceId;
};

/**
 * A `source:kind:name` reference whose source part `qualifier` names, such as the registration ID
 * where a message must stay stable.
 */
export const pickReference = (
  qualifier: (sourceRegistrationId: string) => string,
  address: AddressFacts,
): string => referenceOfParts({ ...address, source: qualifier(address.sourceRegistrationId) });

/**
 * The resources among `known` that a reference Tack cannot read most likely meant: each named by
 * the reference's last part, from the source its first part names when it has several parts. An old
 * `source:name` or bare `name` so finds each resource it named.
 */
export const meantAddresses = <Address extends AddressFacts>(
  index: { readonly sources?: ReadonlyArray<ReferenceSource> },
  known: ReadonlyArray<Address>,
  reference: string,
): ReadonlyArray<Address> => {
  const parts = reference.split(":");
  const name = parts.at(-1);
  const source = parts.length > 1 ? parts[0] : undefined;
  return known.filter(
    (address) =>
      address.name === name &&
      (source === undefined ||
        source === address.sourceRegistrationId ||
        source === sourceQualifier(index, address.sourceRegistrationId)),
  );
};

/**
 * The reference `tack pick` reads and every pick command Tack prints: `source:kind:name`, such as
 * `tools:skill:review`. The source is the label when it names the source unambiguously, otherwise
 * the registration ID.
 */
export const pickReferenceFor = (
  index: { readonly sources?: ReadonlyArray<ReferenceSource> },
  address: AddressFacts,
): string => pickReference((id) => sourceQualifier(index, id), address);
