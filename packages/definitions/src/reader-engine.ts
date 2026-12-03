import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { ReviewSavedSchema } from "./review.ts";

/** One docs resource, named by the source that declares it and its name there. */
const DocsResourceReferenceSchema = Schema.Struct({
  sourceRegistrationId: Schema.String,
  name: Schema.String,
});

/**
 * What the docs reader serves for one project: the project root, each attached docs resource, the
 * issues found while resolving them, and the resource new pages go to by default.
 */
export const ReaderProjectInputSchema = Schema.Struct({
  project: Schema.Struct({ name: Schema.String, root: Schema.String }),
  resources: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        ...DocsResourceReferenceSchema.fields,
        sourcePath: Schema.String,
        directoryPath: Schema.String,
        readerConfig: Schema.optional(
          Schema.Struct({ kind: Schema.Literals(["source", "file"]), path: Schema.String }),
        ),
      }),
    ),
  ),
  issues: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        resource: DocsResourceReferenceSchema,
        sourcePath: Schema.String,
        code: Schema.String,
        message: Schema.String,
        path: Schema.optional(Schema.String),
      }),
    ),
  ),
  defaultWritingResource: Schema.optional(DocsResourceReferenceSchema),
});

/**
 * Why the docs reader engine could not start: the project's reader configuration is invalid, the
 * port is taken, or the engine failed in another way.
 */
export class ReaderEngineStartError extends Schema.TaggedError<ReaderEngineStartError>()(
  "ReaderEngineStartError",
  {
    kind: Schema.Literals(["configuration", "port-in-use", "engine"]),
    message: Schema.String,
    /** The port that is taken, for `port-in-use`. */
    port: Schema.optionalKey(Schema.Number),
  },
) {}

/** What `Start` asks of the engine: the project, the port, its build folders and Tack's version. */
export const ReaderEngineStartSchema = Schema.Struct({
  input: ReaderProjectInputSchema,
  /** The port to serve on; 0 lets the engine choose a free one. */
  port: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65_535 })),
  /** The generated theme folder; the caller creates it and removes it once the engine has ended. */
  theme: Schema.String,
  /** Rspack's persistent build cache, outside the project so its repository stays clean. */
  buildCache: Schema.String,
  /** The Tack release stamp the reader shows. */
  version: Schema.optionalKey(Schema.String),
  /** The project's review folder, where the reader saves the reviews it is sent; absent, none. */
  reviews: Schema.optionalKey(Schema.String),
});

/**
 * The contract between the docs extension and the reader engine, which runs in a process of its
 * own: `Start` builds and serves the project and answers its URL; `Diagnostics` streams the
 * engine's own log lines, such as a rebuild that failed, until the engine ends; `Reviews` streams
 * each review batch the reader saved.
 */
export class ReaderEngineRpcs extends RpcGroup.make(
  Rpc.make("Start", {
    payload: ReaderEngineStartSchema,
    success: Schema.Struct({ url: Schema.String }),
    error: ReaderEngineStartError,
  }),
  Rpc.make("Diagnostics", { success: Schema.String, stream: true }),
  Rpc.make("Reviews", { success: ReviewSavedSchema, stream: true }),
) {}
