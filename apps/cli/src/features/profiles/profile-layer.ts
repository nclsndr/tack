import { Effect, Schema } from "effect";
import {
  choiceNamespaceIdentity,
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
  ResourceAddressSchema,
  resourceAddressIdentity,
  SelectableAddressSchema,
  type Catalog,
  type ResourceAddress,
} from "../../domain/sources/catalog-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { allChoices, profileLayersOf, withProfileLayers } from "../../domain/state/state-intent.ts";
import { kindIsOn } from "../../domain/extensions/extension-need.ts";
import { heldMembers } from "../../domain/profiles/profile-parts.ts";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import { profileParts } from "@tackup/definitions";
import type { State } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import { requireChoiceNamespace } from "../choices/choice.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { profileReference } from "../sources/declared-profile.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import { resolveProfileLayer } from "../sources/profile-layers.ts";
import { registeredProfileOwner } from "./profile-reference.ts";

/**
 * What a layer does to one of its members: it `added` or `removed` it, `kept` it because something
 * else selects it too, or never brings it because an exclude, a same-name include or a blocked
 * dependency keeps it out. A member that needs a project does nothing in a user layer, a script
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
  },
) {}

const refuse = (
  first: { readonly code: string; readonly message: string },
  ...rest: ReadonlyArray<{ readonly code: string; readonly message: string }>
) =>
  Effect.fail(
    new ProfileLayerError({
      code: first.code,
      message: [first, ...rest].map(({ message }) => message).join(" "),
      findings: [first, ...rest],
    }),
  );

/** A request to enable or disable one `SOURCE:PROFILE` in one namespace. */
export type ProfileLayerRequest = {
  readonly reference: string;
  readonly namespace: Namespace;
};

/** What each member of a layer gains from it, by selecting the namespace with and without it. */
const layerMembers = (
  state: State,
  catalog: Catalog,
  others: ReadonlyArray<ResolvedProfileLayer>,
  layer: ResolvedProfileLayer,
  gained: "added" | "removed",
): ReadonlyArray<LayerMember> => {
  const { namespace } = layer;
  const select = (layers: ReadonlyArray<ResolvedProfileLayer>) => {
    const { selection, resolution } = resolveContextSelection(
      state,
      catalog,
      layers,
      namespace,
      false,
    );
    return {
      decisions: new Map(
        selection.decisions.map((decision) => [
          resourceAddressIdentity(decision.address),
          decision,
        ]),
      ),
      selected: new Set(selectedDependencyAddresses(resolution).map(resourceAddressIdentity)),
    };
  };
  const without = select(others);
  const withLayer = select([...others, layer]);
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
      return {
        outcome:
          decision?._tag === "not-selected" &&
          (decision.reason === "exclude" || decision.reason === "superseded")
            ? decision.reason === "exclude"
              ? "excluded"
              : "superseded"
            : "blocked",
      };
    }
    if (without.selected.has(identity) === false) return { outcome: gained };
    const decision = without.decisions.get(identity);
    return {
      outcome: "kept",
      by: decision?._tag === "selected" ? decision.reason : "dependency",
    };
  };
  return layer.members.map((address) => ({ address, ...outcomeOf(address) }));
};

/** The change payload of a layer, from the state, the other layers and the layer's resolution. */
const layerChange = (
  snapshot: { readonly state: State; readonly catalog: Catalog },
  layers: ReadonlyArray<ResolvedProfileLayer>,
  layer: ResolvedProfileLayer,
  enabled: boolean,
  changed: boolean,
): ProfileLayerChange => {
  const { state, catalog } = snapshot;
  const { namespace, sourceRegistrationId, profileName, reference } = layer;
  const identity = profileLayerIdentity(layer);
  const others = layersIn(layers, namespace).filter(
    (other) => profileLayerIdentity(other) !== identity,
  );
  const members = layerMembers(state, catalog, others, layer, enabled ? "added" : "removed");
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
    picks: { include: includes.length, exclude: picks.length - includes.length },
    redundantPicks: enabled
      ? includes
          .map(({ address }) => address)
          .filter((address) => named.has(resourceAddressIdentity(address)))
      : [],
  };
};

/** Persists a namespace's layers through the writer, after the checks every layer write passes. */
const writeLayers = (
  writer: StateCheckpointWriter,
  namespace: Namespace,
  change: (layers: ReadonlyArray<ProfileLayer>) => ReadonlyArray<ProfileLayer>,
) =>
  writer.checkpoint((state) =>
    Effect.gen(function* () {
      yield* requireChoiceNamespace(state, namespace);
      yield* requireDefaultSelection(state, namespace);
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
  { reference, namespace }: ProfileLayerRequest,
) {
  yield* requireChoiceNamespace(snapshot.state, namespace);
  yield* requireDefaultSelection(snapshot.state, namespace);
  const sources = yield* snapshot.sourceInspections;
  const named = registeredProfileOwner(sources, reference);
  if (named.owner === undefined) return yield* refuse(named.finding);
  const layer = yield* resolveProfileLayer(sources, yield* snapshot.catalog, {
    sourceRegistrationId: named.owner.registration.id,
    profileName: named.profileName,
  });
  const [first, ...rest] = layer.issues;
  if (first !== undefined) return yield* refuse(first, ...rest);
  return { ...layer, namespace };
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
  const layer = yield* requireEnableableLayer(snapshot, request);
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
  return layerChange({ state, catalog }, yield* snapshot.profileLayers, layer, true, changed);
});

/** Whether a source inspection is the one the first part of a `SOURCE:PROFILE` names. */
const namesSource = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  id: string,
  sourceName: string | undefined,
) =>
  id === sourceName ||
  sources.some((source) => source.registration.id === id && source.label === sourceName);

/** The layers a `SOURCE:PROFILE` names; SOURCE is a label, or the ID of a source without one. */
const layersNamed = (
  sources: ReadonlyArray<DeclaredSourceInspection>,
  layers: ReadonlyArray<ProfileLayer>,
  reference: string,
) => {
  const [sourceName, profileName] = reference.split(":");
  return layers.filter(
    (layer) =>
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
  { reference, namespace }: ProfileLayerRequest,
) {
  const { state } = snapshot;
  yield* requireChoiceNamespace(state, namespace);
  yield* requireDefaultSelection(state, namespace);
  const sources = yield* snapshot.sourceInspections;
  const catalog = yield* snapshot.catalog;
  const layers = yield* snapshot.profileLayers;
  const stored = profileLayersOf(state, namespace);
  const [match, ...more] = layersNamed(sources, stored, reference);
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
  if (match === undefined) {
    const { owner, profileName } = registeredProfileOwner(sources, reference);
    if (
      owner === undefined ||
      profileDeclarations(owner.registration.canonicalPath, owner.declaration).declarations.every(
        (entry) => entry.name !== profileName,
      )
    )
      return yield* refuse({
        code: "profile-layer-not-found",
        message: `${reference} names no declared or enabled profile. ${
          stored.length === 0
            ? "No profile is enabled here."
            : `Enabled here: ${stored.map((layer) => layerName(sources, layer)).join(", ")}.`
        }`,
      });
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
