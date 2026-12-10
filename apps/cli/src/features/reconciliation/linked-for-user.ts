import { adapterDescriptor } from "../../domain/adapters/adapter.ts";
import { deliversKind, keptAdapters } from "../../domain/adapters/adapter-layout.ts";
import { managedLinksOf } from "../../domain/links/link-record-schema.ts";
import type { Choice, UserLinkedExclude } from "../../domain/choices/choice-schema.ts";
import { selectedDependencyAddresses } from "../../domain/choices/dependency-resolution.ts";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import type { ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { resolveContextSelection } from "../../domain/profiles/profile-application.ts";
import {
  isLinkableAddress,
  resourceAddressIdentity,
  type Catalog,
  type LinkableAddress,
} from "../../domain/sources/catalog-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import type { ShadowedResource } from "../../domain/hints/setup-warnings.ts";

/** A resource that a user sync links for one adapter. */
export type UserLink = {
  readonly adapter: AdapterId;
  readonly address: LinkableAddress;
};

/**
 * What a user sync links: each skill or agent the user namespace selects, for every enabled
 * adapter that delivers its kind into the user's folders, and for every disabled adapter whose user
 * folder of that kind an enabled adapter's harness keeps. It is decided from the selection and the
 * enabled adapters, not from the adapters one sync names, so a removed user pick gives a project its
 * own link back on the next sync.
 */
export const userLinksOf = (
  state: State,
  catalog: Catalog,
  layers: ReadonlyArray<ResolvedProfileLayer>,
): ReadonlyArray<UserLink> => {
  const addresses = selectedDependencyAddresses(
    resolveContextSelection(state, catalog, layers, { _tag: "user" }).resolution,
  ).filter(isLinkableAddress);
  const enabled = state.data.enabledAdapters;
  const kept = keptAdapters(
    managedLinksOf(state.data.links).filter((link) => link.target._tag === "user"),
    enabled,
  );
  return [
    ...enabled.flatMap((adapter) =>
      addresses
        .filter((address) =>
          deliversKind(adapterDescriptor(adapter), { _tag: "user" }, address.kind),
        )
        .map((address) => ({ adapter, address })),
    ),
    ...kept.flatMap(({ adapter, kinds }) =>
      addresses
        .filter((address) => kinds.includes(address.kind))
        .map((address) => ({ adapter, address })),
    ),
  ];
};

/** Whether two resources are different ones of one kind and name, which one folder cannot hold. */
const isNamesake = (left: LinkableAddress, right: LinkableAddress) =>
  left.kind === right.kind &&
  left.name === right.name &&
  resourceAddressIdentity(left) !== resourceAddressIdentity(right);

/**
 * The resources among a project's `selected` ones that a unit leaves to the user's link: the ones
 * one of `readers` links for the user. A harness would list such a resource twice, once from each
 * folder. A resource whose name another selected resource of its kind needs stays in, so the plan
 * still reports that collision.
 *
 * @param readers - The adapters whose harness reads the unit's folder: its own adapter, and for a
 *   kept folder the enabled adapters keeping it, whose user link the harness also loads.
 */
export const linkedForUser = (
  selected: ReadonlyArray<LinkableAddress>,
  userLinks: ReadonlyArray<UserLink>,
  readers: ReadonlyArray<AdapterId>,
): ReadonlyArray<LinkableAddress> => {
  const linked = new Set(
    userLinks.flatMap((link) =>
      readers.includes(link.adapter) ? [resourceAddressIdentity(link.address)] : [],
    ),
  );
  const sharesName = (address: LinkableAddress) =>
    selected.some((other) => isNamesake(other, address));
  return selected.filter(
    (address) => linked.has(resourceAddressIdentity(address)) && sharesName(address) === false,
  );
};

/**
 * The resources each project selects that share their kind and name with a different resource the
 * user namespace links, grouped by pair with every enabled adapter that links both: the adapter's
 * harness reaches one from the user's folder and the other from the project's. The same resource
 * in both is no pair, since the planner leaves it to the user's link, and neither is a resource
 * that collides with a namesake on its own side: Tack links neither of those.
 */
export const shadowedResources = (
  userLinks: ReadonlyArray<UserLink>,
  projects: ReadonlyArray<
    Pick<ShadowedResource, "projectName" | "fixed"> & {
      readonly selected: ReadonlyArray<LinkableAddress>;
    }
  >,
): ReadonlyArray<ShadowedResource> => {
  const linked = userLinks.filter(
    (link) =>
      userLinks.some(
        (other) => other.adapter === link.adapter && isNamesake(other.address, link.address),
      ) === false,
  );
  return projects.flatMap(({ fixed, projectName, selected }) =>
    selected.flatMap((project) => {
      if (selected.some((other) => isNamesake(other, project))) return [];
      const pairs = linked
        .filter(
          ({ adapter, address }) =>
            isNamesake(address, project) &&
            deliversKind(adapterDescriptor(adapter), { _tag: "project-root" }, project.kind),
        )
        .reduce((byUser, { adapter, address }) => {
          const identity = resourceAddressIdentity(address);
          const adapters = [...(byUser.get(identity)?.adapters ?? []), adapter];
          return byUser.set(identity, { adapters, fixed, projectName, project, user: address });
        }, new Map<string, ShadowedResource>());
      return [...pairs.values()];
    }),
  );
};

/**
 * The project excludes among `choices` whose resource `userLinks` links for the user. The
 * project's own link goes, but the user's stays in front of every harness in the project, so such
 * an exclude hides nothing until the resource is excluded for the user too.
 */
export const userLinkedExcludes = (
  userLinks: ReadonlyArray<UserLink>,
  choices: ReadonlyArray<Choice>,
): ReadonlyArray<UserLinkedExclude> => {
  const linked = new Set(userLinks.map((link) => resourceAddressIdentity(link.address)));
  return choices.flatMap(({ address, decision, namespace }) =>
    decision === "exclude" &&
    namespace._tag === "project" &&
    isLinkableAddress(address) &&
    linked.has(resourceAddressIdentity(address))
      ? [{ address, projectName: namespace.projectName }]
      : [],
  );
};
