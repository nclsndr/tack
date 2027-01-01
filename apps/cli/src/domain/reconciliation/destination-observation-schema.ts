import { Schema } from "effect";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import type { ManagedLinkEvidence } from "../links/managed-link-schema.ts";

/** A read-only classification of one prospective managed destination. */
export const DestinationObservationSchema = Schema.Union([
  Schema.TaggedStruct("absent", { destinationPath: CanonicalPathSchema }),
  Schema.TaggedStruct("entry", {
    destinationPath: CanonicalPathSchema,
    entryType: Schema.Literals(["file", "directory", "special"]),
  }),
  Schema.TaggedStruct("relative-link", {
    canonicalTarget: CanonicalPathSchema,
    destinationPath: CanonicalPathSchema,
    rawTarget: Schema.String,
  }),
  Schema.TaggedStruct("unresolved-relative-link", {
    destinationPath: CanonicalPathSchema,
    message: Schema.String,
    rawTarget: Schema.String,
  }),
  Schema.TaggedStruct("absolute-link", {
    destinationPath: CanonicalPathSchema,
    rawTarget: Schema.String,
  }),
  Schema.TaggedStruct("access-failed", {
    destinationPath: CanonicalPathSchema,
    message: Schema.String,
    operation: Schema.Literals(["read-link", "resolve-link-target", "stat"]),
  }),
]);

/** One JSON-safe destination observation. */
export type DestinationObservation = typeof DestinationObservationSchema.Type;

/** Proves that an observed relative link currently resolves to the source its evidence records. */
export const linkResolvesToEvidence = (
  observation: DestinationObservation,
  evidence: ManagedLinkEvidence,
) =>
  observation._tag === "relative-link" &&
  observation.canonicalTarget === evidence.sourceDirectoryPath;
