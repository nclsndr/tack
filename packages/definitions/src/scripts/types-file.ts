import { Schema } from "effect";

/** What `tack script types` does, or did, to one file. */
const TypesFileActionSchema = Schema.Literals(["create", "update", "unchanged", "keep"]);
export type TypesFileAction = typeof TypesFileActionSchema.Type;

/** The `types` plan: the source folder, each file's action, and whether the stub is in scope. */
export const TypesPlanSchema = Schema.Struct({
  directory: Schema.String,
  files: Schema.Array(Schema.Struct({ path: Schema.String, action: TypesFileActionSchema })),
  /**
   * Whether the source's `tsconfig.json` includes the stub; `null` when Tack cannot read it, so the
   * author checks it by hand.
   */
  inScope: Schema.NullOr(Schema.Boolean),
});

/** The `types` plan, as {@link TypesPlanSchema} describes it. */
export type TypesPlan = typeof TypesPlanSchema.Type;
