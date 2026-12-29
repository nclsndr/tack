/**
 * The payloads the engine sends the browser - the boot, one page whole and a delta - as
 * Schemas, so the browser checks each answer before it shows it. This module loads only `effect` and
 * the author component names, so both the engine and the browser load it.
 */
import { Schema } from "effect";
import { authorComponentNames } from "../authoring/kinds.ts";
import type { ComponentFinding } from "../authoring/check.ts";
import type { MetadataFinding } from "../authoring/frontmatter.ts";
import type { PageQuestion } from "../authoring/questions.ts";
import type { PageIconIssue } from "../icons/collect.ts";
import type { AttachedResource } from "../project-summary.ts";
import type {
  PageImport,
  PageMetadata,
  ReaderCheckout,
  ReaderPage,
  ReaderPageResource,
  ReaderResourceIssue,
  SourceBlock,
  SourceReference,
} from "../types.ts";

/** A list the corpus types declare mutable. */
const List = <S extends Schema.Constraint>(item: S) => Schema.mutable(Schema.Array(item));

const SourceReferenceSchema = Schema.Struct({
  path: Schema.String,
  startLine: Schema.Number,
  endLine: Schema.Number,
  kind: Schema.optionalKey(Schema.Literals(["data", "fragment", "implementation"])),
}) satisfies Schema.Codec<SourceReference>;

const SourceBlockSchema = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  readable: Schema.String,
  raw: Schema.String,
  version: Schema.String,
  source: SourceReferenceSchema,
  contributors: List(SourceReferenceSchema),
  implementations: Schema.optionalKey(List(SourceReferenceSchema)),
}) satisfies Schema.Codec<SourceBlock>;

const PageMetadataSchema = Schema.Struct({
  title: Schema.String,
  type: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(Schema.String),
  tags: List(Schema.String),
  layout: Schema.optionalKey(Schema.String),
}) satisfies Schema.Codec<PageMetadata>;

const PageImportSchema = Schema.Struct({
  specifier: Schema.String,
  identifiers: List(Schema.String),
  source: SourceReferenceSchema,
}) satisfies Schema.Codec<PageImport>;

const PageQuestionSchema = Schema.Struct({
  id: Schema.String,
  number: Schema.String,
  title: Schema.String,
  multiple: Schema.Boolean,
  context: Schema.optionalKey(Schema.String),
  options: Schema.Array(
    Schema.Struct({
      letter: Schema.String,
      value: Schema.String,
      label: Schema.String,
      recommended: Schema.Boolean,
    }),
  ),
  line: Schema.Number,
  version: Schema.String,
}) satisfies Schema.Codec<PageQuestion>;

const PageResourceSchema = Schema.Struct({
  sourceRegistrationId: Schema.String,
  name: Schema.String,
  sourcePath: Schema.String,
}) satisfies Schema.Codec<ReaderPageResource>;

/** One page whole, as `/__tack/page` answers and a delta carries it. */
export const ReaderPageSchema = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  relativePath: Schema.String,
  route: Schema.String,
  title: Schema.String,
  metadata: PageMetadataSchema,
  blocks: List(SourceBlockSchema),
  imports: List(PageImportSchema),
  questions: Schema.optionalKey(Schema.Array(PageQuestionSchema)),
  searchText: Schema.String,
  source: Schema.String,
  resource: Schema.optionalKey(PageResourceSchema),
}) satisfies Schema.Codec<ReaderPage>;

/** What the project root had checked out; the status carries it too. */
export const ReaderCheckoutSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("branch"), name: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("detached"), commit: Schema.String }),
]) satisfies Schema.Codec<ReaderCheckout>;

const AttachedResourceSchema = Schema.Struct({
  sourceRegistrationId: Schema.String,
  name: Schema.String,
  sourcePath: Schema.String,
  directoryPath: Schema.String,
}) satisfies Schema.Codec<AttachedResource>;

const ResourceIssueSchema = Schema.Struct({
  resource: Schema.Struct({ sourceRegistrationId: Schema.String, name: Schema.String }),
  sourcePath: Schema.String,
  code: Schema.String,
  message: Schema.String,
  path: Schema.optional(Schema.String),
  invalidSettings: Schema.optional(
    Schema.Struct({ file: Schema.String, keys: Schema.Array(Schema.String) }),
  ),
}) satisfies Schema.Codec<ReaderResourceIssue>;

const IconIssueSchema = Schema.Struct({
  path: Schema.String,
  line: Schema.Number,
  name: Schema.optionalKey(Schema.String),
  message: Schema.String,
  suggestions: Schema.Array(Schema.String),
}) satisfies Schema.Codec<PageIconIssue>;

const ComponentFindingSchema = Schema.Struct({
  path: Schema.String,
  line: Schema.Number,
  component: Schema.Literals([...authorComponentNames, "import"]),
  message: Schema.String,
}) satisfies Schema.Codec<ComponentFinding>;

const MetadataFindingSchema = Schema.Struct({
  path: Schema.String,
  line: Schema.Number,
  message: Schema.String,
}) satisfies Schema.Codec<MetadataFinding>;

/** Every field of the boot but its pages, which a delta carries apart. */
const bootFields = {
  /** The project root this reader serves. */
  projectRoot: Schema.String,
  project: Schema.Struct({ name: Schema.String }),
  /** Every attached docs resource, including one that could not load. */
  resources: List(AttachedResourceSchema),
  /** What the project root had checked out at compile time; `null` outside git. */
  checkout: Schema.NullOr(ReaderCheckoutSchema),
  /** The Tack release stamp the CLI passed, absent when none was passed. */
  version: Schema.optional(Schema.String),
  revision: Schema.String,
  token: Schema.String,
  /** Whether this session takes reviews. */
  reviews: Schema.optional(Schema.Boolean),
  metadata: Schema.Struct({
    types: List(Schema.String),
    statuses: List(Schema.String),
    tags: List(Schema.String),
  }),
  /** Archive-shelf folders, each as its resource's identity and its path inside the resource. */
  archive: List(Schema.String),
  issues: Schema.optionalKey(List(ResourceIssueSchema)),
  /** `<Icon>` uses of served pages the reader cannot draw; they join the issue popover. */
  iconIssues: Schema.optionalKey(List(IconIssueSchema)),
  /** Author components of served pages used so they cannot work; they join the popover. */
  componentIssues: Schema.optionalKey(List(ComponentFindingSchema)),
  /** Frontmatter of served pages that is ignored because it cannot be read; it joins the popover. */
  metadataIssues: Schema.optionalKey(List(MetadataFindingSchema)),
  complete: Schema.optionalKey(Schema.Boolean),
};

/** The corpus the reader boots with, as `/__tack/boot` answers it. */
export const ReaderBootSchema = Schema.Struct({
  ...bootFields,
  pages: List(ReaderPageSchema),
});

/** The payload the reader boots with in the browser for one served corpus. */
export type ReaderBoot = typeof ReaderBootSchema.Type;

/**
 * The change from the boot at revision `since` to the boot at `revision`: every field but the
 * pages, the pages that are new or changed, and the order of the pages by path when
 * it changed. A save of one page leaves the order out, so the event does not carry the path of
 * every page.
 */
export const BootDeltaSchema = Schema.Struct({
  since: Schema.String,
  revision: Schema.String,
  boot: Schema.Struct(bootFields),
  order: Schema.optionalKey(Schema.Array(Schema.String)),
  pages: Schema.Array(ReaderPageSchema),
});

/** A boot delta, as the `delta` event carries it. */
export type BootDelta = typeof BootDeltaSchema.Type;
