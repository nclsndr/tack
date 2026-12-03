import { Schema } from "effect";
import { SourceRegistrationIdSchema } from "../shared/identity.ts";

/** The extensionless declared identity of one script entrypoint. */
export const ScriptAddressSchema = Schema.Struct({
  kind: Schema.Literal("script"),
  name: Schema.String.check(Schema.isMinLength(1)),
  sourceRegistrationId: SourceRegistrationIdSchema,
});

/** One argument a script declares, as `defineScript` takes it. */
const ArgumentDeclarationSchema = Schema.Struct({
  type: Schema.Literals(["string", "number", "boolean"]),
  description: Schema.optionalKey(Schema.String),
  default: Schema.optionalKey(Schema.Json),
  optional: Schema.optionalKey(Schema.Boolean),
  multiple: Schema.optionalKey(Schema.Boolean),
  choices: Schema.optionalKey(Schema.Array(Schema.String)),
});
/** What a loaded script declares: its arguments by name and its secret names. */
export const ScriptDeclarationsSchema = Schema.Struct({
  args: Schema.Record(Schema.String, ArgumentDeclarationSchema),
  secrets: Schema.Array(Schema.String),
});
export type ScriptDeclarations = typeof ScriptDeclarationsSchema.Type;
/** The `script show` payload: where a script lives and what it declares, arguments in declaration order. */
export const ScriptShowPayloadSchema = Schema.Struct({
  kind: Schema.Literal("script-show"),
  address: ScriptAddressSchema,
  description: Schema.String,
  filePath: Schema.String,
  sourcePath: Schema.String,
  arguments: Schema.Array(
    Schema.Struct({ name: Schema.String, ...ArgumentDeclarationSchema.fields }),
  ),
  secrets: Schema.Array(Schema.String),
});
