import { Schema } from "effect";
import { PortableNameSchema } from "../identity/identity-schema.ts";
import { sortedUnique } from "../identity/ordering.ts";
import { SourceRegistrationIdSchema } from "../sources/source-schema.ts";

/**
 * One profile layer of a namespace: a declared profile the operator enabled there. The registration
 * and the profile name identify it, because a source's label can change.
 */
export const ProfileLayerSchema = Schema.Struct({
  sourceRegistrationId: SourceRegistrationIdSchema,
  profileName: PortableNameSchema,
});

/** A profile layer; see {@link ProfileLayerSchema}. */
export type ProfileLayer = typeof ProfileLayerSchema.Type;

/** Returns the canonical identity of one profile layer within its namespace. */
export const profileLayerIdentity = (layer: ProfileLayer) =>
  `${layer.sourceRegistrationId}\u0000${layer.profileName}`;

/** The profile layers of one namespace, sorted and unique. */
export const ProfileLayersSchema = Schema.Array(ProfileLayerSchema).check(
  sortedUnique(profileLayerIdentity, {
    duplicate: "Profile layers must be unique within each namespace.",
    unordered: "Profile layers must use canonical code-unit ordering.",
  }),
);
