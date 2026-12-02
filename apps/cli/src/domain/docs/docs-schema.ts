import { Schema } from "effect";
import { NextCommandsSchema } from "../hints/next-commands.ts";
import { resourceAddressIdentity } from "../sources/catalog-schema.ts";

/** One docs resource by source and name, as the docs slice of state stores it. */
export { DocsResourceReferenceSchema } from "@tackup/definitions";
import { DocsResourceReferenceSchema } from "@tackup/definitions";
export type DocsResourceReference = typeof DocsResourceReferenceSchema.Type;
/**
 * A docs resource as an operator names it, optionally qualified by source label or ID.
 */
export type DocsResourceRequest = {
  readonly reference: string;
};
/** Compares docs identities without conflating resources from different sources. */
export const docsResourceIdentity = (resource: DocsResourceReference): string =>
  resourceAddressIdentity({ ...resource, kind: "docs" });
/** The folder, relative to each project root, that docs mount under. */
export { DocsDestinationSchema } from "@tackup/definitions";
/** Reports actionable docs selection, configuration, and mount failures. */
export class DocsError extends Schema.TaggedError<DocsError>()("DocsError", {
  code: Schema.String,
  message: Schema.String,
  /** Safe public facts that let an operator repair the input, such as ambiguous candidates. */
  details: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  /** The commands the message names as the fix, as data the envelope's `next` is filled from. */
  next: Schema.optionalKey(NextCommandsSchema),
}) {}
