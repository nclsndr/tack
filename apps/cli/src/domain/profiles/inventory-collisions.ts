import { kindAndNameKey } from "../choices/choice-schema.ts";
import { isLinkableKind } from "../resources/kinds.ts";
import { resourceAddressIdentity, type ResourceAddress } from "../sources/catalog-schema.ts";

/** A linked kind and name that several exact resources claim, so no harness folder can hold both. */
export type DeliveryCollision<Address extends ResourceAddress = ResourceAddress> = {
  /** The shared `kind:name`, such as `skill:review`. */
  readonly name: string;
  /** Each distinct resource that claims it, in the order first given: two or more. */
  readonly addresses: readonly [Address, Address, ...Array<Address>];
};

/** Finds linked deliveries (skill, command, agent) claimed by several exact source identities. */
export const profileDeliveryCollisions = <Address extends ResourceAddress>(
  addresses: ReadonlyArray<Address>,
): ReadonlyArray<DeliveryCollision<Address>> => {
  const distinct = new Map(
    addresses
      .filter((address) => isLinkableKind(address.kind))
      .map((address) => [resourceAddressIdentity(address), address]),
  );
  return [...Map.groupBy(distinct.values(), kindAndNameKey).values()].flatMap(
    ([first, second, ...rest]) =>
      first === undefined || second === undefined
        ? []
        : [{ name: `${first.kind}:${first.name}`, addresses: [first, second, ...rest] as const }],
  );
};
