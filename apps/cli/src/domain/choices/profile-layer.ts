import { Schema } from "effect";
import { ProfileLayerSchema } from "./profile-layer-schema.ts";
import { choiceNamespaceIdentity, type Namespace } from "./choice-schema.ts";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import { ResourceAddressSchema } from "../sources/catalog-schema.ts";

/**
 * One enabled profile layer as its source declares it now. A `complete` layer brings every member;
 * an `incomplete` one brings the members that resolve; an `unavailable` one brings nothing.
 */
export const ResolvedProfileLayerSchema = Schema.Struct({
  ...ProfileLayerSchema.fields,
  /** The `SOURCE:PROFILE` that names it; absent when no unique label names its source. */
  reference: Schema.optionalKey(Schema.String),
  /** The folder of the registered source that declares it, which `tack profile check` reads. */
  sourcePath: Schema.optionalKey(CanonicalPathSchema),
  resolution: Schema.Literals(["complete", "incomplete", "unavailable"]),
  members: Schema.Array(ResourceAddressSchema),
  /** Why it is not complete: one issue per thing that does not resolve. */
  issues: Schema.Array(Schema.Struct({ code: Schema.String, message: Schema.String })),
});

/** An enabled profile layer as its source declares it now, with the namespace it is enabled in. */
export type ResolvedProfileLayer = typeof ResolvedProfileLayerSchema.Type & {
  readonly namespace: Namespace;
};

/** The resolved layers of one namespace. */
export const layersIn = (
  layers: ReadonlyArray<ResolvedProfileLayer>,
  namespace: Namespace,
): ReadonlyArray<ResolvedProfileLayer> => {
  const identity = choiceNamespaceIdentity(namespace);
  return layers.filter((layer) => choiceNamespaceIdentity(layer.namespace) === identity);
};

/** A resolved layer without its namespace, as a report that groups layers by namespace holds it. */
export const reportedLayer = ({
  namespace: _grouped,
  ...layer
}: ResolvedProfileLayer): typeof ResolvedProfileLayerSchema.Type => layer;
