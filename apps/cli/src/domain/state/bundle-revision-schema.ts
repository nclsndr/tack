import { SourceRegistrationIdSchema } from "@tackup/definitions";
import { Schema } from "effect";
import { ChoiceSchema, NamespaceSchema } from "../choices/choice-schema.ts";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import { ProjectNameSchema } from "../projects/project-schema.ts";
import { ResourceKindSchema } from "../resources/kinds.ts";
import { BundleDigestSchema } from "../sources/bundle-facts.ts";

/**
 * One thing in Tack's state that refers to a bundle revision. The first four are the operator's
 * intent. The rest are what a delivery left: a link Tack made, a removal it still owes, an
 * interrupted change it recovers next, and the entry of a hook in a harness settings file.
 */
const BundleUseSchema = Schema.Union([
  Schema.TaggedStruct("fixed-application", {
    namespace: NamespaceSchema,
    profileName: Schema.String,
  }),
  Schema.TaggedStruct("include", {
    namespace: NamespaceSchema,
    kind: ResourceKindSchema,
    name: Schema.String,
  }),
  Schema.TaggedStruct("profile-layer", { namespace: NamespaceSchema, profileName: Schema.String }),
  Schema.TaggedStruct("docs-attachment", { projectName: ProjectNameSchema, name: Schema.String }),
  Schema.TaggedStruct("link", { destinationPath: CanonicalPathSchema }),
  Schema.TaggedStruct("pending-removal", { destinationPath: CanonicalPathSchema }),
  Schema.TaggedStruct("interrupted-change", { destinationPath: CanonicalPathSchema }),
  Schema.TaggedStruct("hook-entry", { settingsPath: CanonicalPathSchema, hook: Schema.String }),
]);
/** One thing in Tack's state that refers to a bundle revision. */
export type BundleUse = typeof BundleUseSchema.Type;

/** A bundle revision: the digest of its archive, and the folder that holds its payload. */
const revisionFields = { identity: BundleDigestSchema, path: CanonicalPathSchema };

/** A revision that stays, with everything that still refers to it. */
const keptFields = { ...revisionFields, uses: Schema.NonEmptyArray(BundleUseSchema) };

/** The commands that remove each bundle revision nothing refers to, as a message names them. */
export const bundleRevisionCommands =
  "`tack bundle apply`, `tack project remove`, `tack state reset` or `tack state clean --pending`";

/**
 * What a command does with the bundle revisions: those it removes, as nothing refers to them once it
 * is done, each with its sources, whose labels are free again, and the excludes that go with it; and
 * those that stay although the command ends a use of them, or although only an earlier delivery
 * refers to them.
 */
export const BundleRevisionPlanSchema = Schema.Struct({
  removed: Schema.Array(
    Schema.Struct({
      ...revisionFields,
      sources: Schema.Array(
        Schema.Struct({ registrationId: SourceRegistrationIdSchema, label: Schema.String }),
      ),
      excludes: Schema.Array(ChoiceSchema),
    }),
  ),
  kept: Schema.Array(Schema.Struct(keptFields)),
});
export type BundleRevisionPlan = typeof BundleRevisionPlanSchema.Type;

/**
 * What became of each revision a plan removes: `removed`, `kept` because something the plan expected
 * to go still refers to it, or `failed` because its payload could not be removed. The last two stay
 * registered, so a later command finds them again.
 */
export const BundleRevisionOutcomesSchema = Schema.Array(
  Schema.Union([
    Schema.TaggedStruct("removed", revisionFields),
    Schema.TaggedStruct("kept", keptFields),
    Schema.TaggedStruct("failed", { ...revisionFields, message: Schema.String }),
  ]),
);
export type BundleRevisionOutcome = (typeof BundleRevisionOutcomesSchema.Type)[number];
