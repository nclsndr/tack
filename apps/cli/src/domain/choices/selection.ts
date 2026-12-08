import { Match, Schema } from "effect";
import { isBuiltinSkill } from "./builtin.ts";
import { resolveDependencyClosure, type DependencyResolution } from "./dependency-resolution.ts";
import {
  NamespaceSchema,
  ChoiceSchema,
  choiceNamespaceIdentity,
  kindAndNameKey,
  type Namespace,
  type Choice,
} from "./choice-schema.ts";
import { sortAndDedupeBy } from "../identity/ordering.ts";
import {
  ProfileLayersSchema,
  profileLayerIdentity,
  type ProfileLayer,
} from "./profile-layer-schema.ts";
import {
  SelectableAddressSchema,
  SkillActivationSchema,
  catalogSelectableEntries,
  resourceAddressIdentity,
  type Catalog,
  type ResourceAddress,
  type SelectableAddress,
  type SelectableCatalogEntry,
} from "../sources/catalog-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";

/** How project compatibility contributed to one initial selection decision. */
const InitialSelectionCompatibilitySchema = Schema.Literals([
  "compatible",
  "forced",
  "incompatible",
  "not-applicable",
]);

/**
 * One selected or omitted catalog resource before dependency closure. The decision names the
 * resource by address; the catalog it was decided from holds the resource itself.
 */
const InitialSelectionDecisionSchema = Schema.Union([
  Schema.TaggedStruct("selected", {
    address: SelectableAddressSchema,
    compatibility: Schema.Literals(["compatible", "forced", "not-applicable"]),
    reason: Schema.Literals(["default", "include"]),
  }),
  Schema.TaggedStruct("selected", {
    address: SelectableAddressSchema,
    compatibility: Schema.Literals(["compatible", "forced", "not-applicable"]),
    reason: Schema.Literal("profile"),
    /** The enabled profile layers that bring the resource. */
    profiles: ProfileLayersSchema,
  }),
  Schema.TaggedStruct("not-selected", {
    address: SelectableAddressSchema,
    compatibility: Schema.Literals(["compatible", "incompatible", "not-applicable"]),
    reason: Schema.Literals(["exclude", "opt-in", "project-incompatible", "superseded"]),
    /** The enabled profile layers whose member an exclude or a superseding include keeps out. */
    profiles: Schema.optionalKey(ProfileLayersSchema),
  }),
]);

/** The complete deterministic initial decision set for one namespace. */
export const InitialSelectionSchema = Schema.Struct({
  decisions: Schema.Array(InitialSelectionDecisionSchema),
  namespace: NamespaceSchema,
  unresolvedChoices: Schema.Array(ChoiceSchema),
});

/** One initial selection decision. */
export type InitialSelectionDecision = typeof InitialSelectionDecisionSchema.Type;

/** The initial selection result before dependencies are resolved. */
export type InitialSelection = typeof InitialSelectionSchema.Type;

/** One profile layer of the namespace being selected, with the members its profile names. */
type SelectionLayer = ProfileLayer & { readonly members: ReadonlyArray<ResourceAddress> };

/** Inputs to initial selection resolution. */
export type ResolveInitialSelectionInput = {
  readonly choices: ReadonlyArray<Choice>;
  readonly entries: ReadonlyArray<SelectableCatalogEntry>;
  /** The namespace's enabled profile layers; none when absent. */
  readonly layers?: ReadonlyArray<SelectionLayer>;
  readonly namespace: Namespace;
};

type Compatibility = typeof InitialSelectionCompatibilitySchema.Type;
type ObservedCompatibility = Exclude<Compatibility, "forced">;

const compatibilityFor = (
  namespace: Namespace,
  entry: SelectableCatalogEntry,
): ObservedCompatibility =>
  Match.value(namespace).pipe(
    Match.tag("user", () => "not-applicable" as const),
    Match.tag("project", ({ projectName }) =>
      entry.projects.length === 0 || entry.projects.includes(projectName)
        ? ("compatible" as const)
        : ("incompatible" as const),
    ),
    Match.exhaustive,
  );

/**
 * The resources whose `projects` metadata names no registered project, with the names each lists:
 * they are compatible with no project, so no project selects them by default. A bundle's
 * resource is left out: only its fixed application selects it.
 */
export const unmatchedProjectEntries = (
  catalog: Pick<Catalog, "entries">,
  projectNames: ReadonlySet<string>,
) =>
  catalogSelectableEntries(catalog).flatMap((entry) => {
    const [first, ...rest] = entry.projects;
    return entry.origin !== "bundle" &&
      first !== undefined &&
      entry.projects.every((name) => projectNames.has(name) === false)
      ? [{ address: entry.address, projects: [first, ...rest] as const }]
      : [];
  });

const decisionFor = (
  namespace: Namespace,
  entry: SelectableCatalogEntry,
  choice: Choice | undefined,
  compatibility: ObservedCompatibility,
  claim: { readonly byInclude: boolean; readonly byLayer: boolean; readonly byBuiltin: boolean },
  profiles: ReadonlyArray<ProfileLayer>,
): InitialSelectionDecision => {
  const wanted = profiles.length === 0 ? {} : { profiles };
  if (choice?.decision === "exclude") {
    return {
      _tag: "not-selected",
      compatibility,
      address: entry.address,
      reason: "exclude",
      ...wanted,
    };
  }

  // Naming a resource, by an include or by enabling a profile that has it, overrides its
  // activation and its project restriction.
  const named = compatibility === "incompatible" ? "forced" : compatibility;
  if (choice?.decision === "include") {
    return { _tag: "selected", compatibility: named, address: entry.address, reason: "include" };
  }

  if (profiles.length > 0) {
    return claim.byInclude || claim.byBuiltin
      ? {
          _tag: "not-selected",
          compatibility,
          address: entry.address,
          reason: "superseded",
          ...wanted,
        }
      : {
          _tag: "selected",
          compatibility: named,
          address: entry.address,
          reason: "profile",
          profiles,
        };
  }

  if (entry.origin === "bundle") {
    return {
      _tag: "not-selected",
      address: entry.address,
      compatibility: "not-applicable",
      reason: "opt-in",
    };
  }

  const activation = activationIn(entry, namespace._tag);
  if (activation === "opt-in") {
    return {
      _tag: "not-selected",
      compatibility,
      address: entry.address,
      reason: "opt-in",
    };
  }

  if (compatibility === "incompatible") {
    return {
      _tag: "not-selected",
      compatibility,
      address: entry.address,
      reason: "project-incompatible",
    };
  }

  // An explicit include wins over a same-name twin that a layer brings or that is only selected by
  // default, and a layer member wins over a default twin, so choosing one candidate resolves a name
  // clash without an exclude. Two includes of one name both stay selected and keep colliding,
  // because the operator asked for both, and so do the members of two layers: layers have no order.
  if (claim.byInclude || claim.byLayer) {
    return {
      _tag: "not-selected",
      compatibility,
      address: entry.address,
      reason: "superseded",
    };
  }

  return { _tag: "selected", address: entry.address, compatibility, reason: "default" };
};

/** Resolves choices, profile layers and declared defaults for one independent namespace. */
export const resolveInitialSelection = ({
  choices,
  entries,
  layers = [],
  namespace,
}: ResolveInitialSelectionInput): InitialSelection => {
  const namespaceIdentity = choiceNamespaceIdentity(namespace);
  const namespaceChoices = choices
    .filter((choice) => choiceNamespaceIdentity(choice.namespace) === namespaceIdentity)
    .sort((left, right) =>
      compareCodeUnits(
        resourceAddressIdentity(left.address),
        resourceAddressIdentity(right.address),
      ),
    );
  // Every choice is exact: it names one resource by its source, kind and name.
  const choicesByAddress = new Map(
    namespaceChoices.map((choice) => [resourceAddressIdentity(choice.address), choice]),
  );
  const sortedEntries = [...entries].sort((left, right) =>
    compareCodeUnits(resourceAddressIdentity(left.address), resourceAddressIdentity(right.address)),
  );
  const decisionOf = (entry: SelectableCatalogEntry) =>
    choicesByAddress.get(resourceAddressIdentity(entry.address))?.decision;
  // The layers that name each resource, whether or not a choice decides it.
  const layersByAddress = new Map(
    [
      ...layers.reduce(
        (byAddress, { members, profileName, sourceRegistrationId }) =>
          members.reduce(
            (found, member) =>
              found.set(resourceAddressIdentity(member), [
                ...(found.get(resourceAddressIdentity(member)) ?? []),
                { sourceRegistrationId, profileName },
              ]),
            byAddress,
          ),
        new Map<string, ReadonlyArray<ProfileLayer>>(),
      ),
    ].map(([identity, named]) => [identity, sortAndDedupeBy(named, profileLayerIdentity)]),
  );
  const layersOf = (entry: SelectableCatalogEntry) =>
    layersByAddress.get(resourceAddressIdentity(entry.address)) ?? [];
  const namesOf = (claims: (entry: SelectableCatalogEntry) => boolean) =>
    new Set(sortedEntries.filter(claims).map((entry) => kindAndNameKey(entry.address)));
  // An include, or a layer member no choice decides, claims its kind and name against weaker twins.
  const includedNames = namesOf((entry) => decisionOf(entry) === "include");
  const layerNames = namesOf(
    (entry) => decisionOf(entry) === undefined && layersOf(entry).length > 0,
  );
  // A profile never replaces a built-in skill the namespace gets: the release delivers those.
  const builtinNames = namesOf(
    (entry) =>
      isBuiltinSkill(entry) &&
      activationIn(entry, namespace._tag) === "default" &&
      decisionOf(entry) === undefined,
  );
  const catalogAddresses = new Set(
    sortedEntries.map((entry) => resourceAddressIdentity(entry.address)),
  );

  return {
    decisions: sortedEntries.map((entry) =>
      decisionFor(
        namespace,
        entry,
        choicesByAddress.get(resourceAddressIdentity(entry.address)),
        compatibilityFor(namespace, entry),
        {
          byInclude: includedNames.has(kindAndNameKey(entry.address)),
          byLayer: layerNames.has(kindAndNameKey(entry.address)) && isBuiltinSkill(entry) === false,
          byBuiltin: builtinNames.has(kindAndNameKey(entry.address)),
        },
        layersOf(entry),
      ),
    ),
    namespace,
    unresolvedChoices: namespaceChoices.filter(
      (choice) => catalogAddresses.has(resourceAddressIdentity(choice.address)) === false,
    ),
  };
};

/** Each candidate of a name collision that enabled profile layers bring, with those layers. */
export const CollisionLayersSchema = Schema.Array(
  Schema.Struct({ address: SelectableAddressSchema, profiles: ProfileLayersSchema }),
);

/** See {@link CollisionLayersSchema}. */
export type CollisionLayers = typeof CollisionLayersSchema.Type;

/** The candidates among `addresses` that enabled layers bring to a selection, with those layers. */
const collisionLayers = (
  selection: InitialSelection,
  addresses: ReadonlyArray<ResourceAddress>,
): CollisionLayers => {
  const candidates = new Set(addresses.map(resourceAddressIdentity));
  return selection.decisions.flatMap((decision) =>
    decision._tag === "selected" &&
    decision.reason === "profile" &&
    candidates.has(resourceAddressIdentity(decision.address))
      ? [{ address: decision.address, profiles: decision.profiles }]
      : [],
  );
};

/**
 * The candidates among `addresses` that no choice, layer or default selects: only the dependency
 * closure brings them, because a selected resource requires each. An exclude of one would block
 * that requester, so the fix is an include of it, which wins over a default-selected twin.
 */
const requiredCandidates = <Address extends ResourceAddress>(
  selection: InitialSelection,
  addresses: ReadonlyArray<Address>,
): ReadonlyArray<Address> => {
  const selected = new Set(
    selection.decisions.flatMap((decision) =>
      decision._tag === "selected" ? [resourceAddressIdentity(decision.address)] : [],
    ),
  );
  return addresses.filter((address) => selected.has(resourceAddressIdentity(address)) === false);
};

/**
 * What made each candidate of a collision in `namespace` selected, read from that namespace's
 * selection among `namespaces`: the enabled layers that bring some, and those a selected
 * resource requires.
 */
export const collisionReasons = <Address extends ResourceAddress>(
  namespaces: ReadonlyArray<{ readonly selection: InitialSelection }>,
  collision: { readonly namespace: Namespace; readonly addresses: ReadonlyArray<Address> },
): {
  readonly layers?: CollisionLayers;
  readonly required?: ReadonlyArray<Address>;
} => {
  const { addresses } = collision;
  const namespace = choiceNamespaceIdentity(collision.namespace);
  const selections = namespaces
    .map(({ selection }) => selection)
    .filter((selection) => choiceNamespaceIdentity(selection.namespace) === namespace);
  const layers = selections.flatMap((selection) => collisionLayers(selection, addresses));
  const required = selections.flatMap((selection) => requiredCandidates(selection, addresses));
  return {
    ...(layers.length === 0 ? {} : { layers }),
    ...(required.length === 0 ? {} : { required }),
  };
};

/** A resource a layer would bring that your exclude keeps out, with the layers that name it. */
export type LayerOverride = {
  readonly address: SelectableAddress;
  readonly namespace: Namespace;
  readonly profiles: ReadonlyArray<ProfileLayer>;
};

/** Every layer member of a selection that your exclude keeps out. */
export const layerOverrides = ({
  decisions,
  namespace,
}: InitialSelection): ReadonlyArray<LayerOverride> =>
  decisions.flatMap((decision) =>
    decision._tag === "not-selected" &&
    decision.reason === "exclude" &&
    decision.profiles !== undefined
      ? [{ address: decision.address, namespace, profiles: decision.profiles }]
      : [],
  );

/** Inputs to the one selection pipeline shared by reconciliation and status. */
export type ResolveNamespaceSelectionInput = {
  readonly catalog: Pick<Catalog, "entries" | "quarantined"> & Partial<Pick<Catalog, "sources">>;
  readonly choices: ReadonlyArray<Choice>;
  /** The namespace's enabled profile layers. */
  readonly layers: ReadonlyArray<SelectionLayer>;
  readonly namespace: Namespace;
};

/** One namespace's initial decisions and the dependency closure derived from them. */
export type NamespaceSelection = {
  readonly resolution: DependencyResolution;
  readonly selection: InitialSelection;
};

/**
 * The activation a resource declares for one kind of namespace: `activation` for a project, and
 * `user-activation` for the user, which is opt-in when the resource does not set it.
 */
export const activationIn = (
  entry: {
    readonly activation: typeof SkillActivationSchema.Type;
    readonly userActivation?: typeof SkillActivationSchema.Type;
  },
  scope: Namespace["_tag"],
): typeof SkillActivationSchema.Type =>
  scope === "user" ? (entry.userActivation ?? "opt-in") : entry.activation;

/** Selects one namespace's resources: choices, layers and activation, then dependency closure. */
export const resolveNamespaceSelection = ({
  catalog,
  choices,
  layers,
  namespace,
}: ResolveNamespaceSelectionInput): NamespaceSelection => {
  const entries = catalogSelectableEntries(catalog);
  const selection = resolveInitialSelection({
    choices,
    entries,
    layers,
    namespace,
  });
  return {
    resolution: resolveDependencyClosure({
      entries,
      initialSelection: selection,
      quarantined: catalog.quarantined,
      sources: catalog.sources ?? [],
    }),
    selection,
  };
};
