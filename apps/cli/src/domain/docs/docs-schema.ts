import { Schema } from "effect";
import { NextCommandsSchema } from "../hints/next-commands.ts";
import { ProjectNameSchema } from "../projects/project-schema.ts";
import { resourceAddressIdentity } from "../sources/catalog-schema.ts";

/** One docs resource by source and name, as the docs slice of state stores it. */
export { DocsResourceReferenceSchema } from "@tackup/definitions";
import { DocsDestinationSchema, DocsResourceReferenceSchema } from "@tackup/definitions";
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
export const DocsProjectSchema = Schema.Struct({
  projectName: ProjectNameSchema,
  attachments: Schema.Array(DocsResourceReferenceSchema),
  destination: Schema.optionalKey(DocsDestinationSchema),
  defaultWritingResource: Schema.optionalKey(DocsResourceReferenceSchema),
}).check(
  Schema.makeFilter((value) => {
    const identities = value.attachments.map((entry) => docsResourceIdentity(entry));
    return [
      ...(new Set(identities).size === identities.length
        ? []
        : ["Docs attachments must be unique."]),
      ...(value.defaultWritingResource === undefined ||
      identities.includes(docsResourceIdentity(value.defaultWritingResource))
        ? []
        : ["The default writing resource must be attached."]),
    ];
  }),
);
export type DocsProject = typeof DocsProjectSchema.Type;
/** Reports actionable docs selection, configuration, and mount failures. */
export class DocsError extends Schema.TaggedError<DocsError>()("DocsError", {
  code: Schema.String,
  message: Schema.String,
  /** Safe public facts that let an operator repair the input, such as ambiguous candidates. */
  details: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  /** The commands the message names as the fix, as data the envelope's `next` is filled from. */
  next: Schema.optionalKey(NextCommandsSchema),
}) {}
