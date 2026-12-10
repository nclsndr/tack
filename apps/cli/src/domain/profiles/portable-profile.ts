import { portableSourceName } from "./portable-source-name.ts";
import { profileControlledAddresses } from "./profile-policy.ts";
import { profileOwnLabel } from "./profile-resolution.ts";
import type { Catalog, ResourceAddress } from "../sources/catalog-schema.ts";
import { resourceAddressIdentity } from "../sources/catalog-schema.ts";
import { pickReference } from "../references/resource-reference.ts";
import type { Profile } from "./profile-schema.ts";

/**
 * Converts exact local identities to a profile of `source:kind:name` members, each source named by
 * its label: the owner by its own, any other by a label only it has. Refuses an identity guess.
 */
export const portableProfile = (
  name: string,
  ownerId: string,
  addresses: ReadonlyArray<ResourceAddress>,
  catalog: Catalog,
) => {
  const findings: Array<{ readonly code: string; readonly message: string }> = [];
  const ownLabel = profileOwnLabel(catalog, ownerId);
  const members = [
    ...new Map(
      profileControlledAddresses(catalog, addresses).map((value) => [
        resourceAddressIdentity(value),
        value,
      ]),
    ).values(),
  ].flatMap((address) => {
    const label =
      address.sourceRegistrationId === ownerId
        ? ownLabel
        : portableSourceName(catalog, address.sourceRegistrationId);
    if (label === undefined) {
      findings.push({
        code: "profile-copy-source-name",
        message: `${address.kind} ${address.name} needs distinct portable names for its external sources. Repair duplicate or reserved names in tack.yaml; registration IDs are not portable qualifiers.`,
      });
      return [];
    }
    return [pickReference(() => label, address)];
  });
  const profile: Profile = { version: 1, name, members };
  return { profile, findings };
};
