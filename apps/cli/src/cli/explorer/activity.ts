import { isBuiltinSkill } from "../../domain/choices/builtin.ts";
import type { ProfileLayer } from "../../domain/choices/profile-layer-schema.ts";
import { layersIn, type ResolvedProfileLayer } from "../../domain/choices/profile-layer.ts";
import { choiceNamespaceIdentity, type Namespace } from "../../domain/choices/choice-schema.ts";
import type { InitialSelectionDecision } from "../../domain/choices/selection.ts";
import { attachedTo, attachmentOwner, type ExplorerSlots, isAttachedIn } from "./attachments.ts";
import { resolveContextSelection } from "../../domain/profiles/profile-application.ts";
import {
  catalogSelectableEntries,
  resourceAddressIdentity,
  type Catalog,
  type ResourceAddress,
} from "../../domain/sources/catalog-schema.ts";
import { allProfileLayers } from "../../domain/state/state-intent.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { sourceQualifier } from "../../features/sources/resource-reference.ts";

/** Why a resource is or is not delivered to one destination. */
const activityReasons = [
  "default",
  "included",
  "profile",
  "dependency",
  "blocked",
  "excluded",
  "opt-in",
  "other project",
  "superseded",
  "member",
  "required",
  "not a member",
  "locked",
  "attached",
  "detached",
] as const;

/** Whether a resource is delivered to one destination, and why. */
export type ExplorerActivity = {
  readonly active: boolean;
  readonly reason: (typeof activityReasons)[number];
  /**
   * Set on a project when the user scope delivers the resource: every project's agent also loads
   * the user's resources, and sync does not link one the project selects too.
   */
  readonly viaUser?: true;
  /** The enabled profiles, as `source/name`, that bring the resource, or would without a pick. */
  readonly profiles?: ReadonlyArray<string>;
};

/** A declared profile and the inventory its file resolves to. */
export type DeclaredProfile = {
  readonly sourcePath: string;
  readonly sourceRegistrationId: string;
  readonly name: string;
  /** The `SOURCE:PROFILE` that names it; absent when no unique label names its source. */
  readonly reference?: string;
  readonly direct: ReadonlyArray<ResourceAddress>;
  readonly required: ReadonlyArray<ResourceAddress>;
};

/** What a state line describes: the user scope, a project selection or a declared profile. */
export type ActivityScope =
  | { readonly _tag: "user" }
  | { readonly _tag: "project"; readonly projectName: string }
  | { readonly _tag: "profile"; readonly sourcePath: string; readonly profileName: string };

/** One destination's activity for every resource it decides, keyed by address identity. */
export type DestinationActivity = {
  readonly scope: ActivityScope;
  /** `user`, the project name, or the profile as `source/name`. */
  readonly label: string;
  /** The profile, as `source/name`, that fixes this user or project selection. */
  readonly fixedBy?: string;
  /** For a profile: the user or projects it is applied to. */
  readonly appliedTo?: ReadonlyArray<string>;
  /** For a profile: the user or projects it is on for, as a layer. */
  readonly onFor?: ReadonlyArray<string>;
  readonly activities: ReadonlyMap<string, ExplorerActivity>;
};

/** Identifies a scope, so the edited destination can be found among the state lines. */
export const scopeKey = (scope: ActivityScope): string =>
  scope._tag === "profile"
    ? `profile:${scope.sourcePath}\u0000${scope.profileName}`
    : choiceNamespaceIdentity(scope);

const selectedFor = {
  default: "default",
  include: "included",
  profile: "profile",
} as const satisfies Record<
  Extract<InitialSelectionDecision, { _tag: "selected" }>["reason"],
  ExplorerActivity["reason"]
>;

const notSelected = {
  exclude: "excluded",
  "opt-in": "opt-in",
  "project-incompatible": "other project",
  superseded: "superseded",
} as const satisfies Record<
  Extract<InitialSelectionDecision, { _tag: "not-selected" }>["reason"],
  ExplorerActivity["reason"]
>;

/** The marker a row shows for an activity: delivered, not delivered, or blocked. */
const activityGlyph = (activity: ExplorerActivity): string =>
  activity.reason === "blocked" ? "✗" : activity.active ? "●" : "○";

/** `team/dev`, or `team/dev +1` when more enabled profiles name the resource. */
const profilesText = ([first = "", ...more]: ReadonlyArray<string>): string =>
  more.length === 0 ? first : `${first} +${more.length}`;

/**
 * The glyph and reason, as the details panel prints them. A resource an enabled profile brings
 * names that profile as its reason, and one a pick keeps out of it names it after the reason.
 */
export const activityText = (activity: ExplorerActivity): string => {
  const { profiles = [], reason } = activity;
  const words =
    reason === "profile"
      ? profilesText(profiles)
      : [reason, ...(profiles.length === 0 ? [] : [profilesText(profiles)])].join(" · ");
  return `${activityGlyph(activity)} ${words}`;
};

/** The glyph and reason as a row prints them, noting a resource the user scope brings in. */
export const rowActivityText = (activity: ExplorerActivity): string =>
  `${activityText(activity)}${activity.viaUser === true ? " · via user" : ""}`;

/** Names a profile by its source label and name, such as `kit/ci`. */
export const profileLabel = (catalog: Catalog, sourceRegistrationId: string, name: string) =>
  `${sourceQualifier(catalog, sourceRegistrationId)}/${name}`;

/** The enabled profiles that name a decided resource, as `source/name`. */
const profileNames = (
  decision: InitialSelectionDecision | undefined,
  catalog: Catalog,
): ReadonlyArray<string> =>
  (decision !== undefined && "profiles" in decision ? (decision.profiles ?? []) : []).map(
    ({ profileName, sourceRegistrationId }) =>
      profileLabel(catalog, sourceRegistrationId, profileName),
  );

/** The user or projects that use a profile, as a state line names them. */
export const profileNamespaces = (
  uses: ReadonlyArray<{
    readonly namespace: Namespace;
    readonly profileName: string;
    readonly sourceRegistrationId: string;
  }>,
  profile: ProfileLayer,
): ReadonlyArray<string> =>
  uses
    .filter(
      (use) =>
        use.sourceRegistrationId === profile.sourceRegistrationId &&
        use.profileName === profile.profileName,
    )
    .map(({ namespace }) => (namespace._tag === "user" ? "user" : namespace.projectName));

/**
 * Resolves what one user or project selection delivers with the selection `sync` and `status`
 * share, then names the reason for each resource. A fixed profile names membership instead of
 * picks and defaults.
 */
const selectionActivity = (
  state: State,
  catalog: Catalog,
  layers: ReadonlyArray<ResolvedProfileLayer>,
  namespace: Namespace,
  slots: ExplorerSlots,
): DestinationActivity => {
  const { selection, resolution, application } = resolveContextSelection(
    state,
    catalog,
    layers,
    namespace,
    false,
  );
  const decisions = new Map(
    selection.decisions.map((decision) => [resourceAddressIdentity(decision.address), decision]),
  );
  const membersOf = (tag: "selected" | "blocked") =>
    new Set(
      resolution.groups
        .filter((group) => group._tag === tag)
        .flatMap((group) => group.members.map((member) => resourceAddressIdentity(member))),
    );
  const selected = membersOf("selected");
  const blocked = membersOf("blocked");
  const fixed = application !== undefined;
  const resources = catalogSelectableEntries(catalog).map((entry): [string, ExplorerActivity] => {
    const identity = resourceAddressIdentity(entry.address);
    const active = selected.has(identity);
    const decision = decisions.get(identity);
    const reason: ExplorerActivity["reason"] = isBuiltinSkill(entry)
      ? "locked"
      : blocked.has(identity) && active === false
        ? "blocked"
        : fixed
          ? active
            ? decision === undefined
              ? "required"
              : "member"
            : "not a member"
          : decision === undefined
            ? "dependency"
            : decision._tag === "selected"
              ? selectedFor[decision.reason]
              : active
                ? "dependency"
                : notSelected[decision.reason];
    const brought =
      reason === "profile" || reason === "excluded" || reason === "superseded"
        ? profileNames(decision, catalog)
        : [];
    return [identity, { active, reason, ...(brought.length === 0 ? {} : { profiles: brought }) }];
  });
  // What the layers of a daily project attach, beside its own attachments.
  const layered = fixed ? [] : layersIn(layers, namespace);
  const attachments =
    namespace._tag === "project" ? attachedTo(slots, state, [], namespace.projectName) : undefined;
  const attachable =
    attachments === undefined
      ? []
      : catalog.entries.flatMap((entry): ReadonlyArray<[string, ExplorerActivity]> => {
          const owner = attachmentOwner(entry.address.kind);
          if (owner === undefined) return [];
          const attached = isAttachedIn(attachments, owner, entry.address);
          const identity = resourceAddressIdentity(entry.address);
          const profiles = layered.flatMap((layer) =>
            layer.members.some((member) => resourceAddressIdentity(member) === identity)
              ? [profileLabel(catalog, layer.sourceRegistrationId, layer.profileName)]
              : [],
          );
          return [
            [
              identity,
              attached || profiles.length === 0
                ? { active: attached, reason: attached ? "attached" : "detached" }
                : { active: true, reason: "profile", profiles },
            ],
          ];
        });
  return {
    scope: namespace,
    label: namespace._tag === "user" ? "user" : namespace.projectName,
    ...(application === undefined
      ? {}
      : {
          fixedBy: profileLabel(catalog, application.sourceRegistrationId, application.profileName),
        }),
    activities: new Map([...resources, ...attachable]),
  };
};

/** What a declared profile holds: its members, what they require, and nothing else. */
const profileActivity = (
  state: State,
  catalog: Catalog,
  profile: DeclaredProfile,
): DestinationActivity => {
  const identities = (addresses: ReadonlyArray<ResourceAddress>) =>
    new Set(addresses.map((address) => resourceAddressIdentity(address)));
  const direct = identities(profile.direct);
  const required = identities(profile.required);
  const layer = {
    sourceRegistrationId: profile.sourceRegistrationId,
    profileName: profile.name,
  };
  return {
    scope: { _tag: "profile", sourcePath: profile.sourcePath, profileName: profile.name },
    label: profileLabel(catalog, profile.sourceRegistrationId, profile.name),
    appliedTo: profileNamespaces(state.data.profileApplications ?? [], layer),
    onFor: profileNamespaces(allProfileLayers(state), layer),
    activities: new Map(
      catalogSelectableEntries(catalog).map((entry): [string, ExplorerActivity] => {
        const identity = resourceAddressIdentity(entry.address);
        return [
          identity,
          isBuiltinSkill(entry)
            ? { active: false, reason: "locked" }
            : direct.has(identity)
              ? { active: true, reason: "member" }
              : required.has(identity)
                ? { active: true, reason: "required" }
                : { active: false, reason: "not a member" },
        ];
      }),
    ),
  };
};

/**
 * Marks what a project gets from the user scope: what it does not select, and what it selects too,
 * which sync leaves to the user's link.
 */
const withUserReach = (
  project: DestinationActivity,
  user: DestinationActivity,
): DestinationActivity => ({
  ...project,
  activities: new Map(
    [...project.activities].map(([identity, activity]): [string, ExplorerActivity] => [
      identity,
      user.activities.get(identity)?.active === true ? { ...activity, viaUser: true } : activity,
    ]),
  ),
});

/**
 * Every state line in display order: the user scope, each registered project in state order, then
 * each declared profile.
 */
export const explorerActivity = (
  state: State,
  catalog: Catalog,
  layers: ReadonlyArray<ResolvedProfileLayer>,
  profiles: ReadonlyArray<DeclaredProfile>,
  slots: ExplorerSlots,
): ReadonlyArray<DestinationActivity> => {
  const user = selectionActivity(state, catalog, layers, { _tag: "user" }, slots);
  return [
    user,
    ...state.data.projects.map((project) =>
      withUserReach(
        selectionActivity(
          state,
          catalog,
          layers,
          { _tag: "project", projectName: project.name },
          slots,
        ),
        user,
      ),
    ),
    ...profiles.map((profile) => profileActivity(state, catalog, profile)),
  ];
};

/** The activity of one resource in one destination, when that destination decides it. */
export const activityIn = (
  destination: DestinationActivity,
  address: ResourceAddress,
): ExplorerActivity | undefined => destination.activities.get(resourceAddressIdentity(address));
