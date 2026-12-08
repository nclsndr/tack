import { generatedSkillRegistrationId } from "../generated/sources-skill.ts";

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
  return source?.labelOrigin === "clashing" ? sourceId : (source?.label ?? sourceId);
};

/**
 * A `source:kind:name` reference whose source part `qualifier` names, such as the registration ID
 * where a message must stay stable.
 */
export const pickReference = (
  qualifier: (sourceRegistrationId: string) => string,
  address: AddressFacts,
): string => `${qualifier(address.sourceRegistrationId)}:${address.kind}:${address.name}`;

/**
 * The reference `tack pick` reads and every pick command Tack prints: `source:kind:name`, such as
 * `tools:skill:review`. The source is the label when it names the source unambiguously, otherwise
 * the registration ID.
 */
export const pickReferenceFor = (
  index: { readonly sources?: ReadonlyArray<ReferenceSource> },
  address: AddressFacts,
): string => pickReference((id) => sourceQualifier(index, id), address);
