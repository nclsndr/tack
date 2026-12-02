import { type ExtensionId, extensionIds, profileParts } from "@tackup/definitions";
import { resourceKinds } from "../resources/kinds.ts";
import type { ResourceAddress } from "../sources/catalog-schema.ts";

/** A profile's members by the extension that owns their kind; the core's own members in none. */
export const membersByOwner = (
  addresses: ReadonlyArray<ResourceAddress>,
): ReadonlyArray<{ readonly id: ExtensionId; readonly members: ReadonlyArray<ResourceAddress> }> =>
  extensionIds.map((id) => ({
    id,
    members: addresses.filter((address) => resourceKinds[address.kind].owner === id),
  }));

/** The parts among some members that cannot go to the user target, with the words that say so. */
export const projectOnlyParts = (addresses: ReadonlyArray<ResourceAddress>) =>
  membersByOwner(addresses).flatMap(({ id, members }) => {
    const { projectOnly } = profileParts[id];
    return members.length === 0 || projectOnly === undefined
      ? []
      : [{ code: `profile-${id}-require-project`, message: projectOnly }];
  });
