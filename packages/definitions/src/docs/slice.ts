import { Schema } from "effect";
import { PortableNameSchema, SourceRegistrationIdSchema } from "../shared/identity.ts";

/** One docs resource, by the source registration that declares it and its name. */
export const DocsResourceReferenceSchema = Schema.Struct({
  sourceRegistrationId: SourceRegistrationIdSchema,
  name: PortableNameSchema,
});

/** The folder, relative to each project root, that docs mount under. */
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

/** One attached docs resource, and whether it is the project's writing default. */
const DocsAttachmentSchema = Schema.Struct({
  ...DocsResourceReferenceSchema.fields,
  writingDefault: Schema.optionalKey(Schema.Literal(true)),
});

/**
 * The docs extension's part of one project record: the attached resources, at most one of them the
 * writing default, and the mount destination when it is not the default one.
 */
export const DocsProjectSliceSchema = Schema.Struct({
  attachments: Schema.Array(DocsAttachmentSchema),
  destination: Schema.optionalKey(DocsDestinationSchema),
}).check(
  Schema.makeFilter((slice) => {
    const keys = slice.attachments.map(
      (attachment) => `${attachment.sourceRegistrationId}\u0000${attachment.name}`,
    );
    return [
      ...(new Set(keys).size === keys.length ? [] : ["Docs attachments must be unique."]),
      ...(slice.attachments.filter((attachment) => attachment.writingDefault === true).length > 1
        ? ["Docs settings can have at most one explicit writing default."]
        : []),
    ];
  }),
);

/** The docs extension's part of one project record; see {@link DocsProjectSliceSchema}. */
export type DocsProjectSlice = typeof DocsProjectSliceSchema.Type;
