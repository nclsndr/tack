import { Effect, Schema } from "effect";
import {
  choiceNamespaceIdentity,
  kindAndNameKey,
  NamespaceSchema,
  type Namespace,
} from "../../domain/choices/choice-schema.ts";
import {
  layersIn,
  type ResolvedProfileLayer,
  ResolvedProfileLayerSchema,
} from "../../domain/choices/profile-layer.ts";
import {
  profileLayerIdentity,
  type ProfileLayer,
} from "../../domain/choices/profile-layer-schema.ts";
import { selectedDependencyAddresses } from "../../domain/choices/dependency-resolution.ts";
import {
  requireDefaultSelection,
  resolveContextSelection,
} from "../../domain/profiles/profile-application.ts";
import {
  isLinkableAddress,
  ResourceAddressSchema,
  resourceAddressIdentity,
  SelectableAddressSchema,
  type Catalog,
  type ResourceAddress,
  type SelectableAddress,
} from "../../domain/sources/catalog-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { allChoices, profileLayersOf, withProfileLayers } from "../../domain/state/state-intent.ts";
import { isBuiltinSkill } from "../../domain/choices/builtin.ts";
import { kindIsOn } from "../../domain/extensions/extension-need.ts";
import { heldMembers } from "../../domain/profiles/profile-parts.ts";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import { profileParts, selectorFlags } from "@tackup/definitions";
import type { State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import { requireChoiceNamespace } from "../choices/choice.ts";
import { namedSources } from "../sources/resource-reference.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { profileReference } from "../sources/declared-profile.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import { readProfileLayer, resolveProfileLayer } from "../sources/profile-layers.ts";
import { registeredProfileOwner } from "./profile-reference.ts";

/**
 * What a layer does to one of its members: it `added` or `removed` it, `kept` it because something
 * else selects it too, or never brings it because an exclude, a same-name include, a built-in
 * skill or a blocked dependency keeps it out. A member that `collides` once the change is made is
 * selected but not linked, because another selected resource has its name. A member that needs a project does nothing in a user layer, a script
 * only runs by reference, and a member of a kind whose extension is off waits for it.
 */
const LayerMemberSchema = Schema.Struct({
  address: ResourceAddressSchema,
  outcome: Schema.Literals([
    "added",
    "removed",
    "kept",
    "excluded",
    "superseded",
    "collides",
    "built-in",
    "blocked",
    "needs-project",
    "by-reference",
    "extension-off",
  ]),
  /** What selects a `kept` member without this layer. */
  by: Schema.optionalKey(
    Schema.Literals(["include", "profile", "default", "dependency", "attachment"]),
  ),
});

/** One member of a layer and what the layer does to it. */
export type LayerMember = typeof LayerMemberSchema.Type;

/** The `profile enable` and `profile disable` payload: the layer, and what it does to each member. */
export const ProfileLayerChangeSchema = Schema.Struct({
  kind: Schema.Literal("profile-layer-change"),
  enabled: Schema.Boolean,
  changed: Schema.Boolean,
  namespace: NamespaceSchema,
  sourceRegistrationId: ResolvedProfileLayerSchema.fields.sourceRegistrationId,
  profileName: ResolvedProfileLayerSchema.fields.profileName,
  reference: ResolvedProfileLayerSchema.fields.reference,
  members: Schema.Array(LayerMemberSchema),
  /** The selected resources that share a kind and a name because of the change: none is linked. */
  collisions: Schema.optionalKey(Schema.Array(Schema.NonEmptyArray(ResourceAddressSchema))),
  /** How many picks the namespace holds; neither command changes one. */
  picks: Schema.Struct({ include: Schema.Number, exclude: Schema.Number }),
  /** Your includes that equal a member, so they are redundant while the layer is on. */
  redundantPicks: Schema.Array(SelectableAddressSchema),
});

/** The outcome of enabling or disabling one layer. */
export type ProfileLayerChange = Omit<typeof ProfileLayerChangeSchema.Type, "kind">;

/** Refuses a layer change: nothing was written. */
export class ProfileLayerError extends Schema.TaggedError<ProfileLayerError>()(
  "ProfileLayerError",
  {
    code: Schema.String,
    message: Schema.String,
    findings: Schema.Array(Schema.Struct({ code: Schema.String, message: Schema.String })),
    /** The commands that show what to repair. */
    next: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
  },
) {}

type Refusal = { readonly code: string; readonly message: string };

const refuseWith = (
  next: ReadonlyArray<ReadonlyArray<string>>,
  first: Refusal,
  ...rest: ReadonlyArray<Refusal>
) =>
  Effect.fail(
    new ProfileLayerError({
      code: first.code,
      message: [first, ...rest].map(({ message }) => message).join(" "),
      findings: [first, ...rest],
      ...(next.length === 0 ? {} : { next }),
    }),
  );

const refuse = (refusal: Refusal) => refuseWith([], refusal);

/** A request to enable or disable one `SOURCE:PROFILE` in one namespace. */
export type ProfileLayerRequest = {
  readonly reference: string;
  readonly namespace: Namespace;
  /** The layer the operator reviewed, which the reference must still name. */
  readonly expected?: ProfileLayer;
};

/** The groups of selected skills, and of selected commands, that share one name. */
const collisionsOf = (addresses: ReadonlyArray<SelectableAddress>) =>
  [...Map.groupBy(addresses, kindAndNameKey).values()].flatMap(([first, ...rest]) =>
    first === undefined || rest.length === 0 || isLinkableAddress(first) === false
      ? []
      : [[first, ...rest] as const],
  );

/** What each member of a layer gains from it, by selecting the namespace with and without it. */
const layerMembers = (
  state: State,
  catalog: Catalog,
  others: ReadonlyArray<ResolvedProfileLayer>,
  layer: ResolvedProfileLayer,
  gained: "added" | "removed",
): Required<Pick<ProfileLayerChange, "members" | "collisions">> => {
  const { namespace } = layer;
  const select = (layers: ReadonlyArray<ResolvedProfileLayer>) => {
    const { selection, resolution } = resolveContextSelection(
      state,
      catalog,
      layers,
      namespace,
      false,
    );
    const selected = selectedDependencyAddresses(resolution);
    const collisions = collisionsOf(selected);
    return {
      collisions,
      colliding: new Set(collisions.flat().map(resourceAddressIdentity)),
      decisions: new Map(
        selection.decisions.map((decision) => [
          resourceAddressIdentity(decision.address),
          decision,
        ]),
      ),
      selected: new Set(selected.map(resourceAddressIdentity)),
    };
  };
  const without = select(others);
  const withLayer = select([...others, layer]);
  const [before, after] = gained === "added" ? [without, withLayer] : [withLayer, without];
  const delivered = catalog.entries.filter(
    (entry) =>
      isBuiltinSkill(entry) && withLayer.selected.has(resourceAddressIdentity(entry.address)),
  );
  const project =
    namespace._tag === "user"
      ? undefined
      : state.data.projects.find(({ name }) => name === namespace.projectName);
  const has = (addresses: ReadonlyArray<ResourceAddress>, identity: string) =>
    addresses.some((address) => resourceAddressIdentity(address) === identity);
  const outcomeOf = (address: ResourceAddress): Omit<LayerMember, "address"> => {
    const identity = resourceAddressIdentity(address);
    const { owner } = resourceKinds[address.kind];
    if (owner !== "core") {
      const part = profileParts[owner];
      if (part.projectOnly !== undefined && namespace._tag === "user")
        return { outcome: "needs-project" };
      if (kindIsOn(address.kind, state.data.enabledExtensions) === false)
        return { outcome: "extension-off" };
      if (part.members === undefined) return { outcome: "by-reference" };
      if (has(heldMembers(project, owner), identity)) return { outcome: "kept", by: "attachment" };
      return others.some(({ members }) => has(members, identity))
        ? { outcome: "kept", by: "profile" }
        : { outcome: gained };
    }
    if (withLayer.selected.has(identity) === false) {
      const decision = withLayer.decisions.get(identity);
      const reason = decision?._tag === "not-selected" ? decision.reason : undefined;
      if (reason === "exclude") return { outcome: "excluded" };
      if (reason !== "superseded") return { outcome: "blocked" };
      return {
        outcome: delivered.some(
          (entry) => kindAndNameKey(entry.address) === kindAndNameKey(address),
        )
          ? "built-in"
          : "superseded",
      };
    }
    if (after.colliding.has(identity)) return { outcome: "collides" };
    if (without.selected.has(identity) === false) return { outcome: gained };
    // It was selected but not linked, so enabling the layer is what links it.
    if (gained === "added" && without.colliding.has(identity)) return { outcome: gained };
    const decision = without.decisions.get(identity);
    return {
      outcome: "kept",
      by: decision?._tag === "selected" ? decision.reason : "dependency",
    };
  };
  const known = new Set(before.collisions.map(([first]) => kindAndNameKey(first)));
  return {
    members: layer.members.map((address) => ({ address, ...outcomeOf(address) })),
    collisions: after.collisions.filter(([first]) => known.has(kindAndNameKey(first)) === false),
  };
};

/** The change payload of a layer, from the state, the other layers and the layer's resolution. */
const layerChange = (
  snapshot: { readonly state: State; readonly catalog: Catalog },
  layers: ReadonlyArray<ResolvedProfileLayer>,
  layer: ResolvedProfileLayer,
  enabled: boolean,
  changed: boolean,
  builtins: ReadonlyArray<ResourceAddress> = [],
): ProfileLayerChange => {
  const { state, catalog } = snapshot;
  const { namespace, sourceRegistrationId, profileName, reference } = layer;
  const identity = profileLayerIdentity(layer);
  const others = layersIn(layers, namespace).filter(
    (other) => profileLayerIdentity(other) !== identity,
  );
  const change = layerMembers(state, catalog, others, layer, enabled ? "added" : "removed");
  const members: ReadonlyArray<LayerMember> = [
    ...change.members,
    ...builtins.map((address) => ({ address, outcome: "built-in" as const })),
  ];
  const scope = choiceNamespaceIdentity(namespace);
  const picks = allChoices(state).filter(
    (choice) => choiceNamespaceIdentity(choice.namespace) === scope,
  );
  const named = new Set(layer.members.map(resourceAddressIdentity));
  const includes = picks.filter(({ decision }) => decision === "include");
  return {
    enabled,
    changed,
    namespace,
    sourceRegistrationId,
    profileName,
    ...(reference === undefined ? {} : { reference }),
    members,
    ...(change.collisions.length === 0 ? {} : { collisions: change.collisions }),
    picks: { include: includes.length, exclude: picks.length - includes.length },
    redundantPicks: enabled
      ? includes
          .map(({ address }) => address)
          .filter((address) => named.has(resourceAddressIdentity(address)))
      : [],
  };
};

/** Refuses a namespace that cannot hold layers: an unregistered one or a fixed one. */
export const requireLayerNamespace = Effect.fnUntraced(function* (
  state: State,
  namespace: Namespace,
) {
  yield* requireChoiceNamespace(state, namespace);
  yield* requireDefaultSelection(state, namespace);
});

/** Persists a namespace's layers through the writer, after the checks every layer write passes. */
const writeLayers = (
  writer: StateCheckpointWriter,
  namespace: Namespace,
  change: (layers: ReadonlyArray<ProfileLayer>) => ReadonlyArray<ProfileLayer>,
) =>
  writer.checkpoint((state) =>
    Effect.gen(function* () {
      yield* requireLayerNamespace(state, namespace);
      return {
        state: withProfileLayers(state, namespace, change(profileLayersOf(state, namespace))),
        value: undefined,
      };
    }),
  );

/**
 * The layer a request would enable, or the refusal that says why it cannot: an unregistered
 * namespace, a fixed one, a reference nothing declares, or a member that does not resolve.
 */
export const requireEnableableLayer = Effect.fnUntraced(function* (
  snapshot: CommandSnapshot,
  { reference, namespace, expected }: ProfileLayerRequest,
) {
  yield* requireLayerNamespace(snapshot.state, namespace);
  const sources = yield* snapshot.sourceInspections;
  const named = registeredProfileOwner(sources, reference);
  if (named.owner === undefined) return yield* refuse(named.finding);
  const { layer, builtins } = yield* readProfileLayer(sources, yield* snapshot.catalog, {
    sourceRegistrationId: named.owner.registration.id,
    profileName: named.profileName,
  });
  if (expected !== undefined && profileLayerIdentity(layer) !== profileLayerIdentity(expected))
    return yield* refuse({
      code: "profile-layer-changed",
      message: `${reference} now names the profile of another registered source. Reopen the explorer and review the profile again.`,
    });
  const [first, ...rest] = layer.issues;
  if (first !== undefined)
    return yield* refuseWith(
      [["tack", "check", named.owner.registration.canonicalPath]],
      first,
      ...rest,
    );
  return { builtins, layer: { ...layer, namespace } };
});

/**
 * Enables a declared profile as a layer of one namespace: its members join that namespace's
 * selection at every sync until the layer is disabled. It writes one layer record and no pick, and
 * refuses a profile that does not fully resolve.
 */
export const enableProfileLayer = Effect.fn("profiles.enableProfileLayer")(function* (
  writer: StateCheckpointWriter,
  snapshot: CommandSnapshot,
  request: ProfileLayerRequest,
) {
  const { state } = snapshot;
  const { namespace } = request;
  const { layer, builtins } = yield* requireEnableableLayer(snapshot, request);
  const catalog = yield* snapshot.catalog;
  const { profileName, sourceRegistrationId } = layer;
  const changed = profileLayersOf(state, namespace).every(
    (stored) => profileLayerIdentity(stored) !== profileLayerIdentity(layer),
  );
  if (changed)
    yield* writeLayers(writer, namespace, (layers) => [
      ...layers,
      { sourceRegistrationId, profileName },
    ]);
  const layers = yield* snapshot.profileLayers;
  return layerChange({ state, catalog }, layers, layer, true, changed, builtins);
});

/** Whether a source is the one the first part of a `SOURCE:PROFILE` names, as views name it. */
const namesSource = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  id: string,
  sourceName: string | undefined,
) =>
  id === sourceName ||
  namedSources(sources).some(
    (source) => source.registration.id === id && source.label === sourceName,
  );

/**
 * The layers a `SOURCE:PROFILE` names. SOURCE is a label, the folder name the views give a source
 * that does not read, or a registration ID.
 */
const layersNamed = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  layers: ReadonlyArray<ProfileLayer>,
  reference: string,
) => {
  const [sourceName, profileName, extra] = reference.split(":");
  return layers.filter(
    (layer) =>
      extra === undefined &&
      layer.profileName === profileName &&
      namesSource(sources, layer.sourceRegistrationId, sourceName),
  );
};

/** How an operator names one stored layer: by its reference, or by the ID of its source. */
const layerName = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  { sourceRegistrationId, profileName }: ProfileLayer,
) => {
  const owner = sources.find((source) => source.registration.id === sourceRegistrationId);
  return (
    (owner === undefined ? undefined : profileReference(sources, owner, profileName)) ??
    `${sourceRegistrationId}:${profileName}`
  );
};

/**
 * Disables a profile layer: the next sync returns to the namespace's other layers and its own
 * selection. It never writes a pick, and it needs neither the source nor the profile file, so a
 * layer whose source is gone can be disabled too.
 */
export const disableProfileLayer = Effect.fn("profiles.disableProfileLayer")(function* (
  writer: StateCheckpointWriter,
  snapshot: CommandSnapshot,
  { reference, namespace, expected }: ProfileLayerRequest,
) {
  const { state } = snapshot;
  yield* requireLayerNamespace(state, namespace);
  const sources = yield* snapshot.sourceInspections;
  const catalog = yield* snapshot.catalog;
  const layers = yield* snapshot.profileLayers;
  const stored = profileLayersOf(state, namespace);
  const [match, ...more] =
    expected === undefined
      ? layersNamed(sources, stored, reference)
      : stored.filter((layer) => profileLayerIdentity(layer) === profileLayerIdentity(expected));
  if (more.length > 0)
    return yield* refuse({
      code: "profile-layer-ambiguous",
      message: `${reference} names several enabled profiles. Use one of ${layersNamed(
        sources,
        stored,
        reference,
      )
        .map((layer) => layerName(sources, layer))
        .join(", ")}.`,
    });
  if (match === undefined && expected !== undefined) {
    const { layer } = yield* readProfileLayer(sources, catalog, expected);
    return layerChange(
      { state, catalog },
      layers,
      { ...layer, namespace, members: [] },
      false,
      false,
    );
  }
  if (match === undefined) {
    const { owner, profileName } = registeredProfileOwner(sources, reference);
    if (
      owner === undefined ||
      profileDeclarations(owner.registration.canonicalPath, owner.declaration).declarations.every(
        (entry) => entry.name !== profileName,
      )
    )
      return yield* refuseWith(
        // A layer of that name is what a reference to a source that does not read most likely means.
        stored
          .filter((layer) => layer.profileName === reference.split(":")[1])
          .map((layer) => [
            "tack",
            "profile",
            "disable",
            layerName(sources, layer),
            ...selectorFlags(namespace),
          ]),
        {
          code: "profile-layer-not-found",
          message: `${reference} names no declared or enabled profile. ${
            stored.length === 0
              ? "No profile is enabled here."
              : `Enabled here: ${stored.map((layer) => layerName(sources, layer)).join(", ")}.`
          }`,
        },
      );
    const absent = {
      sourceRegistrationId: owner.registration.id,
      profileName,
      reference,
      namespace,
      resolution: "complete" as const,
      members: [],
      issues: [],
    };
    return layerChange({ state, catalog }, layers, absent, false, false);
  }
  const layer = {
    ...(yield* resolveProfileLayer(sources, catalog, match)),
    namespace,
  };
  yield* writeLayers(writer, namespace, (current) =>
    current.filter((other) => profileLayerIdentity(other) !== profileLayerIdentity(match)),
  );
  return layerChange({ state, catalog }, layers, layer, false, true);
});
