import {
  ScriptAddressSchema,
  PortableNameSchema,
  SourceRegistrationIdSchema,
  sorted,
} from "@tackup/definitions";
import { Schema } from "effect";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import { ProjectNameSchema } from "../projects/project-schema.ts";
import { SourceLabelSchema } from "./source-schema.ts";
import { andList } from "../word-lists.ts";
import { inDeclarationOrder } from "./declaration-facts.ts";
import {
  dependencyTargetKinds,
  isLinkableKind,
  isSelectableKind,
  ResourceKindSchema,
  type LinkableKind,
  type ResourceKind,
  type SelectableKind,
} from "../resources/kinds.ts";

/** The only resource-metadata schema version supported by this Tack release. */
export const resourceMetadataVersion = 1 as const;

/** A portable Agent Skills name, shared by directory names and exact addresses. */
export const SkillNameSchema = PortableNameSchema;

/** The activation modes understood by the first catalog resolver. */
export const SkillActivationSchema = Schema.Literals(["default", "opt-in"]);

/**
 * The exact identity of one discovered skill. Every resource address is an exact identity: the
 * source registration that owns it, its kind and its name. No address can be written without its
 * source, so no consumer has to ask whether one was pinned.
 */
export const SkillAddressSchema = Schema.Struct({
  kind: Schema.Literal("skill"),
  name: SkillNameSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
});

/** The filename identity of one discovered agent, which its `name` repeats. */
export const AgentAddressSchema = Schema.Struct({
  kind: Schema.Literal("agent"),
  name: SkillNameSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
});
/** The filename identity of one discovered hook. */
export const HookAddressSchema = Schema.Struct({
  kind: Schema.Literal("hook"),
  name: SkillNameSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
});
/** The source-local identity of a declared document directory. */
export const DocsAddressSchema = Schema.Struct({
  kind: Schema.Literal("docs"),
  name: SkillNameSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
});

/** Resources that may participate in namespace selection. */
export const SelectableAddressSchema = Schema.Union([
  SkillAddressSchema,
  AgentAddressSchema,
  HookAddressSchema,
]);
export type SelectableAddress = typeof SelectableAddressSchema.Type;

/** Resources that adapters can deliver as managed symbolic links. */
export const LinkableAddressSchema = Schema.Union([SkillAddressSchema, AgentAddressSchema]);
export type LinkableAddress = typeof LinkableAddressSchema.Type;

/** Whether an address names a resource that takes part in namespace selection. */
export const isSelectableAddress = <Address extends { readonly kind: ResourceKind }>(
  address: Address,
): address is Extract<Address, { readonly kind: SelectableKind }> => isSelectableKind(address.kind);

/** Whether an address names a resource that adapters deliver as a managed link. */
export const isLinkableAddress = <Address extends { readonly kind: ResourceKind }>(
  address: Address,
): address is Extract<Address, { readonly kind: LinkableKind }> => isLinkableKind(address.kind);

/** The exact identity of any catalog resource, shared with quarantine diagnostics. */
export const ResourceAddressSchema = Schema.Union([
  SkillAddressSchema,
  AgentAddressSchema,
  HookAddressSchema,
  ScriptAddressSchema,
  DocsAddressSchema,
]);
/** A validated catalog address. */
export type ResourceAddress = typeof ResourceAddressSchema.Type;

/**
 * Returns the canonical comparison and lookup key for one exact resource identity. This is the
 * only function that builds the key: every ledger, choice and attachment compares through it.
 */
export const resourceAddressIdentity = (
  address: Pick<ResourceAddress, "kind" | "name" | "sourceRegistrationId">,
) => `${address.sourceRegistrationId}\u0000${address.kind}\u0000${address.name}`;

/** Refuses an entry whose address and registration name different sources. */
const entrySourceAgreement = (entry: {
  readonly address: { readonly sourceRegistrationId: string };
  readonly sourceRegistrationId: string;
}) =>
  entry.address.sourceRegistrationId === entry.sourceRegistrationId
    ? []
    : ["A catalog entry's address and registration must name the same source."];

/**
 * One exact dependency edge to a skill or an agent: the three parts of the `source:kind:name`
 * reference that resource metadata writes, the source by its label.
 */
export const ResourceDependencySchema = Schema.Struct({
  kind: Schema.Literals(dependencyTargetKinds),
  name: SkillNameSchema,
  source: SourceLabelSchema,
});

/** Tack-specific metadata embedded in the Agent Skills metadata carrier. */
export const TackMetadataSchema = Schema.Struct({
  activation: Schema.optionalKey(SkillActivationSchema),
  "user-activation": Schema.optionalKey(SkillActivationSchema),
  /** Each a `source:kind:name` reference, which parsing reads into its {@link ResourceDependencySchema} parts. */
  dependencies: Schema.optionalKey(Schema.Array(Schema.String)),
  projects: Schema.optionalKey(Schema.Array(ProjectNameSchema)),
  version: Schema.Literal(resourceMetadataVersion),
});

/**
 * The characters the Agent Skills format allows in a skill's `description` and `compatibility`. A
 * skill's `name` keeps to `portableNameMaxLength`, through {@link SkillNameSchema}. Tack checks
 * authored skills against them and keeps the skills it generates within them.
 */
export const agentSkillLimits = { description: 1024, compatibility: 500 } as const;

/** Standard metadata keys retain their documented string constraints. */
const SkillCompatibilitySchema = Schema.String.check(Schema.isMinLength(1)).check(
  Schema.isMaxLength(agentSkillLimits.compatibility),
);

/**
 * The frontmatter carrier keeps unknown harness-specific fields while validating
 * the common Agent Skills fields Tack needs for discovery.
 */
export const SkillFrontmatterSchema = Schema.StructWithRest(
  Schema.Struct({
    "allowed-tools": Schema.optionalKey(Schema.String),
    compatibility: Schema.optionalKey(SkillCompatibilitySchema),
    description: Schema.String.check(Schema.isMinLength(1)).check(
      Schema.isMaxLength(agentSkillLimits.description),
    ),
    license: Schema.optionalKey(Schema.String),
    metadata: Schema.optionalKey(Schema.Unknown),
    name: SkillNameSchema,
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
);

/** The Agent Skills metadata mapping, before decoding its nested Tack string. */
export const MetadataCarrierSchema = Schema.StructWithRest(
  Schema.Struct({
    tack: Schema.optionalKey(Schema.String),
  }),
  [Schema.Record(Schema.String, Schema.String)],
);

/**
 * The quarantine code of a resource whose kind and name another of its own source has too: one for
 * a skill, one for any other kind.
 */
export const addressDuplicateCodes = {
  skill: "skill-address-duplicate",
  other: "resource-address-duplicate",
} as const;

/** Stable reasons for excluding one discovered skill from the catalog. */
export const CatalogQuarantineReasonSchema = Schema.Literals([
  addressDuplicateCodes.skill,
  addressDuplicateCodes.other,
  "resource-unreadable",
  "resource-boundary-violation",
  "declaration-invalid",
  "declaration-entry-invalid",
  "declaration-path-invalid",
  "declaration-path-outside-source",
  "declaration-path-missing",
  "declaration-path-wrong-type",
  "declaration-path-overlap",
  "declaration-reaches-source",
  "agent-name-invalid",
  "agent-frontmatter-missing",
  "agent-frontmatter-invalid",
  "agent-name-mismatch",
  "agent-metadata-invalid",
  "hook-name-invalid",
  "hook-file-invalid",
  "hook-metadata-invalid",
  "skill-directory-unreadable",
  "skill-file-unreadable",
  "skill-frontmatter-missing",
  "skill-frontmatter-root-not-mapping",
  "skill-frontmatter-schema-invalid",
  "skill-frontmatter-yaml-malformed",
  "skill-metadata-activation-invalid",
  "skill-metadata-dependency-duplicate",
  "skill-metadata-dependency-invalid",
  "skill-metadata-dependency-kind-unsupported",
  "skill-metadata-not-mapping",
  "skill-metadata-not-string",
  "skill-metadata-root-not-mapping",
  "skill-metadata-schema-invalid",
  "skill-metadata-version-unsupported",
  "skill-metadata-projects-invalid",
  "skill-metadata-yaml-malformed",
  "skill-name-mismatch",
]);

/** A skill or agent of a source, as the rule that each name is unique across the state reads it. */
const NamedResourceSchema = Schema.Struct({
  kind: Schema.Literals(["skill", "agent"]),
  name: Schema.String,
  /** The label of its source, or the source's folder when it has no label of its own. */
  source: Schema.String,
  sourcePath: Schema.String,
  sourceRegistrationId: Schema.String,
  /** Its folder, or its file for an agent. */
  path: Schema.String,
  /** `builtin` when its source ships with Tack, `bundle` when a profile bundle provided it. */
  origin: Schema.optionalKey(Schema.Literals(["builtin", "bundle"])),
});
export type NamedResource = typeof NamedResourceSchema.Type;

/**
 * What holds a resource name: a skill Tack generates, named by what Tack generates it for, or a
 * skill or agent of a source.
 */
export const NameHolderSchema = Schema.Union([
  Schema.TaggedStruct("generated", { generatedFor: Schema.String }),
  Schema.TaggedStruct("resource", { resource: NamedResourceSchema }),
]);
export type NameHolder = typeof NameHolderSchema.Type;

/**
 * A skill or agent whose name another holds: names are unique across Tack's sources and the skills
 * it generates, per kind. A skill that takes a generated skill's name would take the same place in
 * every harness's skills folder, so the catalog keeps it out and no command links anything while
 * it lasts; a name another source's resource holds is refused when a command adds it.
 */
export const ResourceNameTakenSchema = Schema.Struct({
  resource: NamedResourceSchema,
  holder: NameHolderSchema,
});
export type ResourceNameTaken = typeof ResourceNameTakenSchema.Type;

/** The code of every report of a taken name: a catalog issue, a check finding, an error. */
export const resourceNameTakenCode = "resource-name-taken";

/**
 * A source being added or checked, at `sourcePath`, and the name of the guidance skill Tack would
 * generate for it.
 */
export const GuidedSourceNameSchema = Schema.Struct({
  sourcePath: Schema.String,
  skill: Schema.String,
});
export type GuidedSourceName = typeof GuidedSourceNameSchema.Type;

/**
 * The folder of `guided` when `taken` is a skill of another source that takes the name of its
 * guidance skill, so changing `name` in that source's tack.yaml fixes it too; otherwise undefined.
 */
export const renamableGuidedSource = (
  taken: ResourceNameTaken,
  guided: GuidedSourceName | undefined,
) =>
  guided !== undefined &&
  taken.holder._tag === "generated" &&
  taken.resource.name === guided.skill &&
  taken.resource.sourcePath !== guided.sourcePath
    ? guided.sourcePath
    : undefined;

/**
 * A skill or agent as a message names it, after its article: its kind, its name, its source and
 * where it is.
 */
const namedResourceText = (resource: NamedResource) =>
  `${resource.kind} ${resource.name} of the ${resource.origin === "builtin" ? "built-in " : ""}source ${resource.source} at ${resource.path}`;

/** How to rename a skill or agent. */
const renameText = (resource: NamedResource) =>
  `${resource.kind === "skill" ? "its folder" : "its file"} and the name in ${resource.kind === "skill" ? "its SKILL.md" : "its frontmatter"}`;

/** The registered sources to remove, each once, and the command that removes one. */
export const removableSourcesText = (
  sources: ReadonlyArray<Pick<NamedResource, "sourcePath" | "sourceRegistrationId">>,
) => {
  const paths = new Map(sources.map((source) => [source.sourceRegistrationId, source.sourcePath]));
  const named = [...paths].map(([id, path]) => `the source at ${path} (registration ${id})`);
  return `${andList(named)} with \`tack source remove <registration ID>\``;
};

/**
 * The fix for the names a bundle's sources share with `resources` of registered sources: rename
 * those resources, as what a bundle provided cannot be, or remove their sources.
 */
export const bundleNameFix = (resources: ReadonlyArray<NamedResource>) =>
  `Rename ${andList(
    resources.map(
      (resource) =>
        `the ${resource.kind} ${resource.name} of the source ${resource.source} (${renameText(resource)})`,
    ),
  )}, or remove ${removableSourcesText(resources)}.`;

/** What a message of a taken name is about, besides the name: see {@link resourceNameTakenMessage}. */
type TakenNameOptions = {
  readonly renamable?: string;
  readonly toImport?: boolean;
  readonly registered?: boolean;
};

/**
 * The fix for a taken name: rename the side that can be renamed. A generated skill, a built-in
 * resource and one a bundle provided, a retained payload whose digest Tack checks, cannot be, so
 * only the other side is named; when neither can, the bundle is exported again from a source that
 * renames it. `renamable` is the folder of a source being added whose guidance skill takes the
 * name, which a new `name` in its tack.yaml frees too. A skill to import is not in a source yet:
 * another skill is its fix, and so is a rename of a holder that can be renamed. When both sources
 * are `registered` and a bundle provided one, the other can also be removed: {@link bundleNameFix}.
 */
const takenNameFix = (taken: ResourceNameTaken, options: TakenNameOptions) => {
  const { resource, holder } = taken;
  const sides = [resource, ...(holder._tag === "resource" ? [holder.resource] : [])].filter(
    (side) => side.origin === undefined,
  );
  if (options.toImport === true)
    return sides.length > 1
      ? "Choose another skill, or rename that one first."
      : "Choose another skill.";
  const [only, ...others] = sides;
  if (only === undefined)
    return `Neither can be renamed here: export the bundle again from a source that renames that ${resource.kind}, then apply it.`;
  if (holder._tag === "generated")
    return options.renamable === undefined
      ? `Rename that ${resource.kind}: ${renameText(resource)}.`
      : `Rename that ${resource.kind}, ${renameText(resource)}, or change \`name\` in the tack.yaml of the source at ${options.renamable}.`;
  if (others.length > 0) return "Rename one of them.";
  const withBundle = resource.origin === "bundle" || holder.resource.origin === "bundle";
  return options.registered === true && withBundle
    ? bundleNameFix([only])
    : `Rename the ${namedResourceText(only)}: ${renameText(only)}.`;
};

/**
 * The sentence that says what holds the name of `taken.resource`, which `subject` names after its
 * article: a skill Tack generates, by what Tack generates it for, or a resource of a source.
 */
export const takenNameFact = (taken: ResourceNameTaken, subject: string) =>
  `The ${subject} has the name of ${
    taken.holder._tag === "generated"
      ? `the skill Tack generates for ${taken.holder.generatedFor}`
      : `the ${namedResourceText(taken.holder.resource)}`
  }.`;

/**
 * Why `taken.resource` cannot join the state or be linked: its holder has its name. Names are
 * unique across Tack's sources, the built-in ones included, and the skills it generates. The fix
 * renames what can be renamed, never a built-in resource. `toImport` names a skill not in a source
 * yet, one to import, in place of its source. `registered` says that both sources are registered, as
 * in every report of a clash the state holds.
 */
export const resourceNameTakenMessage = (
  taken: ResourceNameTaken,
  options: TakenNameOptions = {},
) =>
  `${takenNameFact(
    taken,
    options.toImport === true
      ? `skill ${taken.resource.name} to import`
      : namedResourceText(taken.resource),
  )} Each skill or agent name is unique across Tack's sources and the skills Tack generates. ${takenNameFix(taken, options)}`;

/** The check to run once the skills of the sources at `sourcePaths` are renamed: one for them all. */
export const renamedSourcesCheck = (sourcePaths: ReadonlyArray<string>) => [
  "tack",
  "source",
  "check",
  ...sorted(sourcePaths),
];

/** Marks a resource provided by the source bundled with this Tack release. */
const builtinOrigin = { origin: Schema.optionalKey(Schema.Literals(["builtin", "bundle"])) };

/** The declared path of the `tack.yaml` entry that put a resource in the catalog. */
const declaredByField = {
  declaredPath: Schema.optionalKey(Schema.String),
};

/** A validated, source-owned entry that can participate in later selection. */
export const SkillCatalogEntrySchema = Schema.Struct({
  ...builtinOrigin,
  ...declaredByField,
  activation: SkillActivationSchema,
  userActivation: Schema.optionalKey(SkillActivationSchema),
  address: SkillAddressSchema,
  dependencies: Schema.Array(ResourceDependencySchema),
  description: Schema.String,
  directoryPath: CanonicalPathSchema,
  frontmatter: Schema.Record(Schema.String, Schema.Unknown),
  projects: Schema.Array(ProjectNameSchema),
  skillFilePath: CanonicalPathSchema,
  sourcePath: CanonicalPathSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
}).check(Schema.makeFilter(entrySourceAgreement));

/** One quarantined discovered directory and its stable reason. */
export const CatalogQuarantineSchema = Schema.Struct({
  address: Schema.optionalKey(ResourceAddressSchema),
  /** The kind the candidate was discovered as, known even when its address is not. */
  candidateKind: Schema.optionalKey(ResourceKindSchema),
  code: CatalogQuarantineReasonSchema,
  directoryPath: CanonicalPathSchema,
  field: Schema.optionalKey(Schema.String),
  message: Schema.String,
  skillFilePath: Schema.optionalKey(CanonicalPathSchema),
  filePath: Schema.optionalKey(CanonicalPathSchema),
  sourcePath: CanonicalPathSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
});

/** A validated skill catalog assembled from current source contents. */
export type SkillCatalogEntry = typeof SkillCatalogEntrySchema.Type;

/** A quarantined catalog candidate. */
export type CatalogQuarantine = typeof CatalogQuarantineSchema.Type;

/**
 * An agent: one Markdown file whose required frontmatter names it and describes it.
 * Every other frontmatter key belongs to the harness that reads the file and is kept unvalidated.
 */
const AgentCatalogEntrySchema = Schema.Struct({
  ...builtinOrigin,
  ...declaredByField,
  activation: SkillActivationSchema,
  userActivation: Schema.optionalKey(SkillActivationSchema),
  address: AgentAddressSchema,
  dependencies: Schema.Array(ResourceDependencySchema),
  description: Schema.String,
  frontmatter: Schema.Record(Schema.String, Schema.Unknown),
  projects: Schema.Array(ProjectNameSchema),
  directoryPath: CanonicalPathSchema,
  filePath: CanonicalPathSchema,
  sourcePath: CanonicalPathSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
}).check(Schema.makeFilter(entrySourceAgreement));

/** One matcher group of a hook: an object whose keys belong to the harness that runs it. */
export const HookGroupSchema = Schema.JsonObject;
/** A hook's own value, untranslated: each harness event name with its non-empty matcher groups. */
export const HookEventsSchema = Schema.Record(
  Schema.String.check(Schema.isMinLength(1)),
  Schema.NonEmptyArray(HookGroupSchema),
).check(
  Schema.makeFilter((events) =>
    Object.keys(events).length === 0 ? ["A hook names at least one event."] : [],
  ),
);
/** A hook's events, each with the matcher groups Tack writes into a harness's settings file. */
export type HookEvents = typeof HookEventsSchema.Type;

/**
 * A hook: one JSON file in Claude Code's hooks format, with a description, its `hooks` object and
 * optional Tack metadata. Only `hooks` reaches a harness; Tack checks its outer shape and passes
 * every event, matcher and handler through untranslated.
 */
const HookCatalogEntrySchema = Schema.Struct({
  ...builtinOrigin,
  ...declaredByField,
  activation: SkillActivationSchema,
  userActivation: Schema.optionalKey(SkillActivationSchema),
  address: HookAddressSchema,
  dependencies: Schema.Array(ResourceDependencySchema),
  description: Schema.String,
  hooks: HookEventsSchema,
  projects: Schema.Array(ProjectNameSchema),
  directoryPath: CanonicalPathSchema,
  filePath: CanonicalPathSchema,
  sourcePath: CanonicalPathSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
}).check(Schema.makeFilter(entrySourceAgreement));
/** A hook as the catalog holds it. */
export type HookCatalogEntry = typeof HookCatalogEntrySchema.Type;

/** A declared TypeScript entrypoint, without executable-contract validation. */
const ScriptCatalogEntrySchema = Schema.Struct({
  ...builtinOrigin,
  address: ScriptAddressSchema,
  declaredPath: Schema.String,
  description: Schema.String,
  directoryPath: CanonicalPathSchema,
  filePath: CanonicalPathSchema,
  sourcePath: CanonicalPathSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
}).check(Schema.makeFilter(entrySourceAgreement));

/** A source-declared document directory and the file of its reader settings. */
const DocsCatalogEntrySchema = Schema.Struct({
  ...builtinOrigin,
  ...declaredByField,
  address: DocsAddressSchema,
  directoryPath: CanonicalPathSchema,
  sourcePath: CanonicalPathSchema,
  sourceRegistrationId: SourceRegistrationIdSchema,
  readerConfig: Schema.Struct({ kind: Schema.Literal("source"), path: CanonicalPathSchema }),
}).check(Schema.makeFilter(entrySourceAgreement));
export type DocsCatalogEntry = typeof DocsCatalogEntrySchema.Type;

/** Catalog resources eligible for selection. */
const SelectableCatalogEntrySchema = Schema.Union([
  SkillCatalogEntrySchema,
  AgentCatalogEntrySchema,
  HookCatalogEntrySchema,
]);
export type SelectableCatalogEntry = typeof SelectableCatalogEntrySchema.Type;

/** Catalog resources that have an adapter destination. */
const LinkableCatalogEntrySchema = Schema.Union([SkillCatalogEntrySchema, AgentCatalogEntrySchema]);
export type LinkableCatalogEntry = typeof LinkableCatalogEntrySchema.Type;

/** The single validated resource union reported by catalog and status. */
const CatalogEntrySchema = Schema.Union([
  SkillCatalogEntrySchema,
  AgentCatalogEntrySchema,
  HookCatalogEntrySchema,
  ScriptCatalogEntrySchema,
  DocsCatalogEntrySchema,
]);
export type CatalogEntry = typeof CatalogEntrySchema.Type;

/** The catalog entry of one kind. */
export type CatalogEntryOf<Kind extends ResourceKind> = Extract<
  CatalogEntry,
  { readonly address: { readonly kind: Kind } }
>;

/** One function per resource kind, each taking the catalog entry of that kind. */
export type EntryKindHandlers<Args extends ReadonlyArray<unknown>, Result> = {
  readonly [Kind in ResourceKind]: (entry: CatalogEntryOf<Kind>, ...args: Args) => Result;
};

/** The handler of one kind, typed so that an entry of that kind is its only entry argument. */
const handlerOf = <Kind extends ResourceKind, Args extends ReadonlyArray<unknown>, Result>(
  handlers: EntryKindHandlers<Args, Result>,
  kind: Kind,
): ((entry: CatalogEntryOf<Kind>, ...args: Args) => Result) => handlers[kind];

/** Turns one handler per kind into a function of any catalog entry. */
export const byEntryKind =
  <Args extends ReadonlyArray<unknown>, Result>(handlers: EntryKindHandlers<Args, Result>) =>
  (entry: CatalogEntry, ...args: Args): Result =>
    handlerOf(handlers, entry.address.kind)(entry, ...args);

/** Narrows a catalog entry to the entries of one kind, read from its address. */
export const isEntryOfKind = <Entry extends CatalogEntry, Kind extends ResourceKind>(
  entry: Entry,
  kind: Kind,
): entry is Extract<Entry, { readonly address: { readonly kind: Kind } }> =>
  entry.address.kind === kind;

/** Returns the canonical file path carried by any catalog entry. */
export const catalogEntryPath = (entry: CatalogEntry): string => {
  if (isEntryOfKind(entry, "skill")) return entry.skillFilePath;
  if (isEntryOfKind(entry, "docs")) return entry.directoryPath;
  return entry.filePath;
};

/** The ephemeral result of resolving all currently healthy registered sources. */
export type Catalog = {
  readonly entries: ReadonlyArray<CatalogEntry>;
  readonly quarantined: ReadonlyArray<CatalogQuarantine>;
  /** The source skills that take the name of a skill Tack generates; absent when there is none. */
  readonly takenGeneratedNames?: ReadonlyArray<ResourceNameTaken>;
  /**
   * The name clashes a later pull or edit brought: each skill or agent of a source whose name a
   * resource of another source holds, an error until one is renamed. Absent when there is none.
   */
  readonly nameClashes?: ReadonlyArray<ResourceNameTaken>;
  /**
   * The registration IDs of the bundle-provided sources nothing in Tack's state uses, such as a
   * revision another one superseded: their skills and agents hold no name. Absent when none is.
   */
  readonly unusedBundleSources?: ReadonlyArray<string>;
  readonly sources?: ReadonlyArray<import("./source-inspection.ts").SourceInspection>;
  readonly unhealthySources: ReadonlyArray<
    Extract<import("./source-inspection.ts").SourceInspection, { status: "unhealthy" }>
  >;
  /** What each healthy source's declarations contribute, keyed by registration ID. */
  readonly declarations?: Readonly<
    Record<string, ReadonlyArray<import("./declaration-facts.ts").DeclarationFacts>>
  >;
};

/**
 * A catalog resolved from the sources present, which holds each of them, with the warnings its
 * resources in the catalog tell.
 */
export type ResolvedCatalog = Catalog & Required<Pick<Catalog, "sources">>;

/** What one source's declarations contribute, in the order of its `tack.yaml`; none when unknown. */
export const sourceDeclarations = (
  catalog: Pick<Catalog, "declarations">,
  sourceRegistrationId: string,
) => catalog.declarations?.[sourceRegistrationId] ?? [];

/** Returns all resources eligible for namespace selection. */
export const catalogSelectableEntries = (catalog: {
  readonly entries: ReadonlyArray<CatalogEntry>;
}): ReadonlyArray<SelectableCatalogEntry> =>
  catalog.entries.filter((entry): entry is SelectableCatalogEntry =>
    isSelectableKind(entry.address.kind),
  );

/** Returns all resources that can produce managed links. */
export const catalogLinkableEntries = (catalog: {
  readonly entries: ReadonlyArray<CatalogEntry>;
}): ReadonlyArray<LinkableCatalogEntry> =>
  catalog.entries.filter((entry): entry is LinkableCatalogEntry =>
    isLinkableKind(entry.address.kind),
  );

/**
 * The names of the skills and of the agents of one source in `catalog`, in the order of its
 * `tack.yaml`: those its guidance skill lists, and the skills its description names.
 */
export const sourceResourceNames = (
  catalog: Pick<Catalog, "entries" | "declarations">,
  sourceRegistrationId: string,
) => {
  const resources = inDeclarationOrder(
    catalogLinkableEntries(catalog).filter(
      (entry) => entry.sourceRegistrationId === sourceRegistrationId,
    ),
    sourceDeclarations(catalog, sourceRegistrationId),
  );
  const named = (kind: LinkableKind) =>
    resources.flatMap(({ address }) => (address.kind === kind ? [address.name] : []));
  return { skills: named("skill"), agents: named("agent") };
};

/**
 * Returns what one resource is on disk: the folder of a skill or docs, the file of the other kinds.
 * A managed link delivers this path, and a bundle copies it.
 */
export const entryRootPath = byEntryKind<[], string>({
  skill: (entry) => entry.directoryPath,
  agent: (entry) => entry.filePath,
  hook: (entry) => entry.filePath,
  script: (entry) => entry.filePath,
  docs: (entry) => entry.directoryPath,
});
