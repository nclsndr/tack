import { Schema } from "effect";
import { NextCommandsSchema } from "../hints/next-commands.ts";
import { ProjectNameSchema } from "../projects/project-schema.ts";
import { SkillNameSchema, resourceAddressIdentity } from "../sources/catalog-schema.ts";
import { SourceRegistrationIdSchema } from "../sources/source-schema.ts";

export const DocsResourceReferenceSchema = Schema.Struct({
  sourceRegistrationId: SourceRegistrationIdSchema,
  name: SkillNameSchema,
});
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
export const DocsDestinationSchema = Schema.String.check(
  Schema.makeFilter((value) =>
    value.length > 0 &&
    value.startsWith("/") === false &&
    value.includes("\\") === false &&
    value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..")
      ? []
      : ["Docs destination must be a relative path inside each project root."],
  ),
);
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
