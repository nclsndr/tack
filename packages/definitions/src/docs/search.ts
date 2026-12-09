import { Schema } from "effect";
import { DocsResourceReferenceSchema } from "./slice.ts";
import { DocsSetupGapSchema, ReaderProjectSchema, ReaderResourceIssueSchema } from "./payloads.ts";

/** The most hits one `docs search` returns when `--limit` is absent. */
export const defaultSearchLimit = 10;

/** The most hits one `docs search` may ask for. */
export const maximumSearchLimit = 50;

/** The longest query `docs search` accepts, after trimming. */
export const maximumSearchQueryLength = 512;

/** A physical range in a saved, authored file; lines are one-based and inclusive. */
const SourceReferenceSchema = Schema.Struct({
  path: Schema.String,
  startLine: Schema.Number,
  endLine: Schema.Number,
  kind: Schema.optionalKey(Schema.Literals(["data", "fragment", "implementation"])),
});

/** One matching document with its provenance and the text blocks that matched. */
const ReaderSearchHitSchema = Schema.Struct({
  document: Schema.Struct({
    path: Schema.String,
    relativePath: Schema.String,
    /**
     * The document's path from the project root through its resource's docs mount, the same on
     * every machine; absent when the resource has no mount path.
     */
    mountPath: Schema.optionalKey(Schema.String),
    title: Schema.String,
    route: Schema.String,
    metadata: Schema.Struct({
      title: Schema.String,
      type: Schema.optionalKey(Schema.String),
      status: Schema.optionalKey(Schema.String),
      tags: Schema.Array(Schema.String),
      layout: Schema.optionalKey(Schema.String),
    }),
    resource: Schema.optionalKey(
      Schema.Struct({ ...DocsResourceReferenceSchema.fields, sourcePath: Schema.String }),
    ),
  }),
  score: Schema.Number,
  matches: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      version: Schema.String,
      source: SourceReferenceSchema,
      contributors: Schema.Array(SourceReferenceSchema),
      excerpt: Schema.String,
    }),
  ),
});

/**
 * The `docs search` payload: the ranked hits within the limit, and whether every attached
 * resource and document loaded.
 */
export const ReaderSearchPayloadSchema = Schema.Struct({
  kind: Schema.Literal("reader-search"),
  project: ReaderProjectSchema,
  complete: Schema.Boolean,
  issues: Schema.Array(ReaderResourceIssueSchema),
  setup: Schema.optionalKey(DocsSetupGapSchema),
  query: Schema.String,
  limit: Schema.Number,
  total: Schema.Number,
  truncated: Schema.Boolean,
  hits: Schema.Array(ReaderSearchHitSchema),
});

/** What one docs search reports. */
export type ReaderSearch = Omit<typeof ReaderSearchPayloadSchema.Type, "kind">;
