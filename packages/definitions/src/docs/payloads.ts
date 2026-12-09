import { Schema } from "effect";
import { DocsDestinationSchema, DocsResourceReferenceSchema } from "./slice.ts";

/** The registered project a reader input belongs to. */
export const ReaderProjectSchema = Schema.Struct({ name: Schema.String, root: Schema.String });

/** An attached resource, or one document inside it, that did not load; a document has a `path`. */
export const ReaderResourceIssueSchema = Schema.Struct({
  resource: DocsResourceReferenceSchema,
  sourcePath: Schema.String,
  code: Schema.String,
  message: Schema.String,
  path: Schema.optional(Schema.String),
  /** The file and keys to edit, when the resource's reader settings themselves fail validation. */
  invalidSettings: Schema.optional(
    Schema.Struct({ file: Schema.String, keys: Schema.Array(Schema.String) }),
  ),
});

/** An incomplete reader setup: the project has no attached docs, with a valid way to attach one. */
export const DocsSetupGapSchema = Schema.Struct({
  code: Schema.Literal("no-docs-attached"),
  message: Schema.String,
  next: Schema.String,
});

/** An incomplete reader setup: the project has no attached docs, with a valid way to attach one. */
export type DocsSetupGap = typeof DocsSetupGapSchema.Type;

/** How one attached resource is mounted in the project, as `docs` reports it. */
export const DocsMountStateSchema = Schema.Literals(["mounted", "unmounted", "conflict", "stale"]);

/** An attached resource the reader can load, with its source and the file of its reader settings. */
const ReaderResourceSchema = Schema.Struct({
  ...DocsResourceReferenceSchema.fields,
  sourcePath: Schema.String,
  directoryPath: Schema.String,
  readerConfig: Schema.optional(
    Schema.Struct({ kind: Schema.Literal("source"), path: Schema.String }),
  ),
});

/**
 * The `docs` payload: the project's attachments, the corpus search and serve would read, how each
 * attachment is mounted, its docs settings, and whether the coverage is complete.
 */
export const DocsListPayloadSchema = Schema.Struct({
  kind: Schema.Literal("docs-list"),
  project: ReaderProjectSchema,
  resources: Schema.Array(ReaderResourceSchema),
  issues: Schema.Array(ReaderResourceIssueSchema),
  documents: Schema.Number,
  mounts: Schema.Array(
    Schema.Struct({
      resource: DocsResourceReferenceSchema,
      destinationPath: Schema.String,
      state: DocsMountStateSchema,
      message: Schema.optionalKey(Schema.String),
    }),
  ),
  settings: Schema.Struct({
    destination: Schema.optionalKey(DocsDestinationSchema),
    defaultWritingResource: Schema.optionalKey(DocsResourceReferenceSchema),
  }),
  /** The resources only an enabled profile attaches, which the project itself does not store. */
  fromProfiles: Schema.optionalKey(Schema.Array(DocsResourceReferenceSchema)),
  setup: Schema.optionalKey(DocsSetupGapSchema),
  complete: Schema.Boolean,
});

/** What inspecting one project's docs reports. */
export type DocsList = Omit<typeof DocsListPayloadSchema.Type, "kind">;

/** The `docs target` payload: a verified writing mount and the resource behind it. */
export const DocsTargetPayloadSchema = Schema.Struct({
  kind: Schema.Literal("docs-target"),
  projectName: Schema.String,
  root: Schema.String,
  resource: DocsResourceReferenceSchema,
  sourceDirectoryPath: Schema.String,
  destinationPath: Schema.String,
  /** The mount's path from the project root, `.tack/docs/LABEL/NAME` by default. */
  mountPath: Schema.String,
});

/** What resolving a writing target reports. */
export type DocsTarget = Omit<typeof DocsTargetPayloadSchema.Type, "kind">;

/** One docs icon a lookup found, with the old Lucide name that matched, if any. */
const DocsIconHitSchema = Schema.Struct({
  name: Schema.String,
  alias: Schema.optionalKey(Schema.String),
});

/** One docs icon a lookup found, with the old Lucide name that matched, if any. */
export type DocsIconHit = typeof DocsIconHitSchema.Type;

/**
 * The `docs icons` payload: the matches by category and the Lucide version they come from. The
 * query is absent when every icon is listed.
 */
export const DocsIconsPayloadSchema = Schema.Struct({
  kind: Schema.Literal("docs-icons"),
  query: Schema.optionalKey(Schema.String),
  lucideVersion: Schema.String,
  count: Schema.Number,
  categories: Schema.Array(
    Schema.Struct({ category: Schema.String, icons: Schema.Array(DocsIconHitSchema) }),
  ),
});

/** What `tack docs icons` reports. */
export type DocsIconLookup = Omit<typeof DocsIconsPayloadSchema.Type, "kind">;

/**
 * The `docs serve` payload: the URL a ready reader serves the project's attached docs on, and the
 * URL of the page `--page` named.
 */
export const ReaderSessionPayloadSchema = Schema.Struct({
  kind: Schema.Literal("reader-session"),
  url: Schema.String,
  page: Schema.optionalKey(Schema.String),
  project: ReaderProjectSchema,
});
