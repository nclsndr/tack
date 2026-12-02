import { Schema } from "effect";
import { DocsDestinationSchema, DocsResourceReferenceSchema } from "./docs-slice.ts";
import { ProjectNameSchema } from "./identity.ts";

/** The most hits one `docs search` returns when `--limit` is absent. */
export const defaultSearchLimit = 10;

/** The most hits one `docs search` may ask for. */
export const maximumSearchLimit = 50;

/** The longest query `docs search` accepts, after trimming. */
export const maximumSearchQueryLength = 512;

/** Compares two docs references within one settings record. */
const referenceKey = (resource: typeof DocsResourceReferenceSchema.Type) =>
  `${resource.sourceRegistrationId}\u0000${resource.name}`;

/** The registered project a reader input belongs to. */
export const ReaderProjectSchema = Schema.Struct({ name: Schema.String, root: Schema.String });

/** An attached resource, or one document inside it, that did not load; a document has a `path`. */
export const ReaderResourceIssueSchema = Schema.Struct({
  resource: DocsResourceReferenceSchema,
  sourcePath: Schema.String,
  code: Schema.String,
  message: Schema.String,
  path: Schema.optional(Schema.String),
});

/** An incomplete reader setup: the project has no attached docs, with a valid way to attach one. */
export const DocsSetupGapSchema = Schema.Struct({
  code: Schema.Literal("no-docs-attached"),
  message: Schema.String,
  next: Schema.String,
});

/** An incomplete reader setup: the project has no attached docs, with a valid way to attach one. */
export type DocsSetupGap = typeof DocsSetupGapSchema.Type;

/** One project's docs settings: its attachments, mount destination and writing default. */
export const DocsProjectSchema = Schema.Struct({
  projectName: ProjectNameSchema,
  attachments: Schema.Array(DocsResourceReferenceSchema),
  destination: Schema.optionalKey(DocsDestinationSchema),
  defaultWritingResource: Schema.optionalKey(DocsResourceReferenceSchema),
}).check(
  Schema.makeFilter((value) => {
    const identities = value.attachments.map((entry) => referenceKey(entry));
    return [
      ...(new Set(identities).size === identities.length
        ? []
        : ["Docs attachments must be unique."]),
      ...(value.defaultWritingResource === undefined ||
      identities.includes(referenceKey(value.defaultWritingResource))
        ? []
        : ["The default writing resource must be attached."]),
    ];
  }),
);
export type DocsProject = typeof DocsProjectSchema.Type;

/** The `docs attach`, `docs detach` and `docs configure` payload: the project's docs settings after the call. */
export const DocsSettingsPayloadSchema = Schema.Struct({
  kind: Schema.Literal("docs-settings"),
  ...DocsProjectSchema.fields,
});

/** How one attached resource is mounted in the project, as `docs` reports it. */
export const DocsMountStateSchema = Schema.Literals(["mounted", "unmounted", "conflict", "stale"]);

/** An attached resource the reader can load, with its source checkout and reader config. */
const ReaderResourceSchema = Schema.Struct({
  ...DocsResourceReferenceSchema.fields,
  sourcePath: Schema.String,
  directoryPath: Schema.String,
  readerConfig: Schema.optional(
    Schema.Struct({ kind: Schema.Literals(["source", "file"]), path: Schema.String }),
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

/** The `docs serve` payload: the URL a ready reader serves the project's attached docs on. */
export const ReaderSessionPayloadSchema = Schema.Struct({
  kind: Schema.Literal("reader-session"),
  url: Schema.String,
  project: ReaderProjectSchema,
});
