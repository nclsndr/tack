import { Schema } from "effect";

/**
 * A portable lowercase name used by skills, commands, docs and source labels. The pattern carries
 * the `u` flag, which matches the same ASCII names, so a JSON Schema built from it keeps the pattern.
 */
export const PortableNameSchema = Schema.String.check(Schema.isMinLength(1))
  .check(Schema.isMaxLength(64))
  .check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u));

/** A label safe to use as a structured Tack identity component. */
export const IdentifierSchema = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
);

/** The name of one registered project. */
export const ProjectNameSchema = IdentifierSchema;

/** The identity Tack gives one source registration: a version-4 UUID. */
export const SourceRegistrationIdSchema = Schema.String.check(Schema.isUUID(4));
