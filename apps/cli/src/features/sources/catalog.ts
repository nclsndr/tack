import { Effect, FileSystem, Path, Schema } from "effect";
import {
  parseAgentDocument,
  parseHookDocument,
  parseSkillDocument,
} from "./resource-frontmatter.ts";
import { discoverSource, catalogQuarantine, type ResourceCandidate } from "./catalog-discovery.ts";
import {
  declarationFacts,
  type DeclarationFacts,
  type DeclarationRecord,
} from "../../domain/sources/declaration-facts.ts";
import {
  addressDuplicateCodes,
  catalogEntryPath,
  entryRootPath,
  GuidedSourceNameSchema,
  isEntryOfKind,
  resourceNameTakenCode,
  resourceNameTakenMessage,
  ResourceNameTakenSchema,
  type NamedResource,
  type ResourceNameTaken,
  sourceDeclarations,
  sourceResourceNames,
  type Catalog,
  type CatalogEntry,
  type ResolvedCatalog,
  type CatalogQuarantine,
  type GuidedSourceName,
} from "../../domain/sources/catalog-schema.ts";
import { publicSourceInspection } from "./source.ts";
import {
  sourceTargetOf,
  type DeclaredSourceInspection,
  type SourceInspection,
} from "../../domain/sources/source-inspection.ts";
import { compareCodeUnits } from "@tackup/definitions";
import { sourceQualifier } from "../../domain/references/resource-reference.ts";
import { nameHolders, takenGeneratedNames } from "../../domain/generated/generated-skill.ts";
import {
  guidanceShortenedWarnings,
  guidanceSkillOf,
} from "../../domain/generated/guidance-skill.ts";
import { agentDescriptionWarnings } from "../../domain/sources/source-guidance.ts";
import { kindAndNameKey } from "../../domain/choices/choice-schema.ts";

export type { Catalog } from "../../domain/sources/catalog-schema.ts";

/** A source inspection; a healthy one also lists what each of its declarations contributes. */
export type SourceDeclarationsView =
  | (Extract<SourceInspection, { status: "healthy" }> & {
      readonly declarations: ReadonlyArray<DeclarationFacts>;
    })
  | Extract<SourceInspection, { status: "unhealthy" }>;

/** What every entry parsed from a candidate carries, whatever its kind. */
type EntryCommon = {
  readonly declaredPath?: string;
  readonly directoryPath: string;
  readonly sourcePath: string;
  readonly sourceRegistrationId: string;
};

type CandidateKind = ResourceCandidate["kind"];
type CandidateOf<K extends CandidateKind> = Extract<ResourceCandidate, { readonly kind: K }>;
type CandidateParser<Candidate extends ResourceCandidate> = (
  candidate: Candidate,
  common: EntryCommon,
) => Effect.Effect<CatalogEntry | CatalogQuarantine, never, FileSystem.FileSystem | Path.Path>;

/**
 * Reads a skill, agent or hook document and parses it, or quarantines the candidate under the given
 * code when the document cannot be read.
 */
const parseDocument = Effect.fnUntraced(function* (
  candidate: Exclude<ResourceCandidate, CandidateOf<"script">>,
  common: EntryCommon,
  unreadable: CatalogQuarantine["code"],
  parse: (encoded: string) => Effect.Effect<CatalogEntry | CatalogQuarantine>,
) {
  const fs = yield* FileSystem.FileSystem;
  const encoded = yield* fs.readFileString(candidate.filePath).pipe(
    Effect.map((value) => ({ value }) as const),
    Effect.catch((error) => Effect.succeed({ error } as const)),
  );
  if ("error" in encoded)
    return catalogQuarantine(
      candidate.source,
      common.directoryPath,
      unreadable,
      encoded.error.message,
      candidate.address,
      candidate.filePath,
      candidate.kind,
    );
  return yield* parse(encoded.value);
});

/** How a candidate of each kind becomes a catalog entry, or a quarantine when it is not valid. */
const candidateParsers: {
  readonly [K in CandidateKind]: CandidateParser<CandidateOf<K>>;
} = {
  skill: Effect.fnUntraced(function* (candidate, common) {
    const path = yield* Path.Path;
    const { source, filePath, address } = candidate;
    return yield* parseDocument(candidate, common, "skill-file-unreadable", (encoded) =>
      parseSkillDocument({ directoryName: path.basename(common.directoryPath), encoded }).pipe(
        Effect.map(({ name, ...metadata }): CatalogEntry => ({
          ...common,
          ...metadata,
          address: { kind: "skill", name, sourceRegistrationId: source.id },
          skillFilePath: filePath,
        })),
        Effect.catch((error) =>
          Effect.succeed({
            ...catalogQuarantine(
              source,
              common.directoryPath,
              error.code,
              error.message,
              address,
              undefined,
              "skill",
            ),
            skillFilePath: filePath,
            ...(error.field === undefined ? {} : { field: error.field }),
          }),
        ),
      ),
    );
  }),
  agent: (candidate, common) => {
    const { source, filePath, address } = candidate;
    const quarantine = (error: {
      readonly code: CatalogQuarantine["code"];
      readonly message: string;
      readonly field?: string;
    }) => ({
      ...catalogQuarantine(
        source,
        common.directoryPath,
        error.code,
        error.message,
        address,
        filePath,
        "agent",
      ),
      ...(error.field === undefined ? {} : { field: error.field }),
    });
    return parseDocument(candidate, common, "resource-unreadable", (encoded) =>
      address === undefined
        ? Effect.succeed(
            quarantine({
              code: "agent-name-invalid",
              message: "An agent filename must have a valid portable name.",
            }),
          )
        : parseAgentDocument({ fileStem: address.name, encoded }).pipe(
            Effect.map(({ name, ...metadata }): CatalogEntry => ({
              ...common,
              ...metadata,
              address: { kind: "agent", name, sourceRegistrationId: source.id },
              filePath,
            })),
            Effect.catch((error) => Effect.succeed(quarantine(error))),
          ),
    );
  },
  hook: (candidate, common) => {
    const { source, filePath, address } = candidate;
    const quarantine = (code: CatalogQuarantine["code"], message: string) =>
      catalogQuarantine(source, common.directoryPath, code, message, address, filePath, "hook");
    return parseDocument(candidate, common, "resource-unreadable", (encoded) =>
      address === undefined
        ? Effect.succeed(
            quarantine("hook-name-invalid", "A hook filename must have a valid portable name."),
          )
        : parseHookDocument(encoded).pipe(
            Effect.map((metadata): CatalogEntry => ({
              ...common,
              ...metadata,
              address: { kind: "hook", name: address.name, sourceRegistrationId: source.id },
              filePath,
            })),
            Effect.catch((error) => Effect.succeed(quarantine(error.code, error.message))),
          ),
    );
  },
  script: (candidate, common) =>
    Effect.succeed({
      ...common,
      address: { ...candidate.address, kind: "script" as const },
      declaredPath: candidate.declaredPath,
      filePath: candidate.filePath,
      description: candidate.description,
    } satisfies CatalogEntry),
};

/** The parser of one kind, typed so that a candidate of that kind is its only argument. */
const candidateParserOf = <K extends CandidateKind>(kind: K): CandidateParser<CandidateOf<K>> =>
  candidateParsers[kind];

/** Parses one candidate with the parser of its kind. */
const parseCandidate = Effect.fnUntraced(function* (candidate: ResourceCandidate) {
  const path = yield* Path.Path;
  return yield* candidateParserOf(candidate.kind)(candidate, {
    declaredPath: candidate.declaredPath,
    directoryPath: path.dirname(candidate.filePath),
    sourcePath: candidate.source.canonicalPath,
    sourceRegistrationId: candidate.source.id,
  });
});
const entryOrder = (left: CatalogEntry, right: CatalogEntry) =>
  compareCodeUnits(left.sourcePath, right.sourcePath) ||
  compareCodeUnits(catalogEntryPath(left), catalogEntryPath(right));

/**
 * The skills among `skills` of the sources `checks` picks out of `sources` that take the name of a
 * skill Tack generates for `sources`, each named by its source's label.
 */
const generatedNameTakers = <Source extends SourceInspection | DeclaredSourceInspection>(
  sources: ReadonlyArray<Source>,
  skills: ReadonlyArray<CatalogEntry>,
  checks: (source: Source) => boolean,
) =>
  takenGeneratedNames(
    sources,
    sources.flatMap((source) =>
      checks(source)
        ? skills
            .filter((entry) => entry.sourceRegistrationId === source.registration.id)
            .map((entry): NamedResource => ({
              kind: "skill",
              name: entry.address.name,
              source: sourceTargetOf(source),
              sourcePath: entry.sourcePath,
              sourceRegistrationId: entry.sourceRegistrationId,
              // No origin: the fix names only this skill, and no built-in skill takes a generated name.
              path: entry.directoryPath,
            }))
        : [],
    ),
  );

/**
 * Splits parsed entries into those the catalog keeps and the skills that take the name of a skill
 * Tack generates for `inspections`, each with its taken name, named by its source's label. A
 * bundle-provided source's skills stay: whether one takes a generated name depends on whether
 * something uses its revision, which {@link withUnusedBundleSources} decides.
 */
const withoutTakenGeneratedNames = (
  parsed: ReadonlyArray<CatalogEntry>,
  inspections: ReadonlyArray<DeclaredSourceInspection>,
) => {
  const skills = parsed.filter((entry) => isEntryOfKind(entry, "skill"));
  const found = generatedNameTakers(
    inspections,
    skills,
    (inspection) => inspection.origin !== "bundle",
  );
  const uses = found.flatMap((taken) =>
    skills
      .filter((entry) => entry.directoryPath === taken.resource.path)
      .map((entry) => ({ entry, taken })),
  );
  const takers = new Set<CatalogEntry>(uses.map(({ entry }) => entry));
  return { entries: parsed.filter((entry) => takers.has(entry) === false), uses };
};

const quarantineOrder = (left: CatalogQuarantine, right: CatalogQuarantine) =>
  compareCodeUnits(
    `${left.sourcePath}\0${left.directoryPath}\0${left.code}`,
    `${right.sourcePath}\0${right.directoryPath}\0${right.code}`,
  );

/**
 * Resolves the unified resource catalog for one validated source-inspection snapshot. A skill that
 * takes the name of a skill Tack generates for `inspections` is held in `takenGeneratedNames` and
 * among its declaration's problems, never as an entry.
 */
export const resolveCatalog = Effect.fnUntraced(function* (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
): Effect.fn.Return<ResolvedCatalog, never, FileSystem.FileSystem | Path.Path> {
  const parsedEntries: Array<CatalogEntry> = [];
  const quarantined: Array<CatalogQuarantine> = [];
  /** The declaration that put each entry in, so counts and problems reach the right row. */
  const declarationOf = new Map<CatalogEntry, DeclarationRecord>();
  const recordsOf = new Map<string, ReadonlyArray<DeclarationRecord>>();
  const unhealthySources: Array<Catalog["unhealthySources"][number]> = [];
  for (const inspection of [...inspections].sort((left, right) =>
    compareCodeUnits(left.registration.canonicalPath, right.registration.canonicalPath),
  )) {
    if (inspection.status === "unhealthy") {
      unhealthySources.push(inspection);
      continue;
    }
    const discovery = yield* discoverSource(inspection.registration, inspection.declaration);
    const docs = discovery.docs;
    docs.entries.forEach((entry, index) => {
      const added =
        inspection.origin === undefined ? entry : { ...entry, origin: inspection.origin };
      parsedEntries.push(added);
      const record = docs.owners[index];
      if (record !== undefined) declarationOf.set(added, record);
    });
    quarantined.push(...docs.quarantined);
    quarantined.push(...discovery.quarantined);
    for (const candidate of discovery.candidates) {
      const parsed = yield* parseCandidate(candidate);
      if ("code" in parsed) {
        quarantined.push(parsed);
        candidate.record.problems.push({
          code: parsed.code,
          message: parsed.message,
          candidatePath: parsed.skillFilePath ?? parsed.filePath ?? parsed.directoryPath,
        });
      } else {
        const added: CatalogEntry =
          inspection.origin === undefined ? parsed : { ...parsed, origin: inspection.origin };
        parsedEntries.push(added);
        declarationOf.set(added, candidate.record);
      }
    }
    recordsOf.set(inspection.registration.id, [...discovery.records, ...docs.records]);
  }
  const { entries, uses } = withoutTakenGeneratedNames(parsedEntries, inspections);
  for (const { entry, taken } of uses)
    declarationOf.get(entry)?.problems.push({
      code: resourceNameTakenCode,
      message: resourceNameTakenMessage(taken),
      candidatePath: entry.directoryPath,
    });
  const groups = entries.reduce((grouped, entry) => {
    const key = JSON.stringify([
      entry.sourceRegistrationId,
      entry.address.kind,
      entry.address.name,
    ]);
    grouped.set(key, [...(grouped.get(key) ?? []), entry]);
    return grouped;
  }, new Map<string, ReadonlyArray<CatalogEntry>>());
  const duplicateEntries = [...groups.values()].filter((group) => group.length > 1).flat();
  const duplicates = new Set(duplicateEntries);
  const duplicateQuarantines = duplicateEntries.map((entry) => {
    const quarantine = catalogQuarantine(
      { canonicalPath: entry.sourcePath, id: entry.sourceRegistrationId },
      entry.directoryPath,
      entry.address.kind === "skill" ? addressDuplicateCodes.skill : addressDuplicateCodes.other,
      "More than one valid resource has the same exact address.",
      entry.address,
      catalogEntryPath(entry),
    );
    declarationOf.get(entry)?.problems.push({
      code: quarantine.code,
      message: quarantine.message,
      candidatePath: catalogEntryPath(entry),
    });
    return quarantine;
  });
  const contributed = new Map<DeclarationRecord, number>();
  for (const entry of entries) {
    const record = declarationOf.get(entry);
    if (record !== undefined && duplicates.has(entry) === false)
      contributed.set(record, (contributed.get(record) ?? 0) + 1);
  }
  const kept = {
    entries: entries.filter((entry) => duplicates.has(entry) === false).sort(entryOrder),
    declarations: Object.fromEntries(
      [...recordsOf].map(([id, records]): [string, ReadonlyArray<DeclarationFacts>] => [
        id,
        records.map((record) => declarationFacts(record, contributed.get(record) ?? 0)),
      ]),
    ),
  };
  return withUnusedBundleSources(
    {
      entries: kept.entries,
      quarantined: [...quarantined, ...duplicateQuarantines].sort(quarantineOrder),
      sources: [...inspections]
        .sort(
          (left, right) =>
            compareCodeUnits(left.origin ?? "registered", right.origin ?? "registered") ||
            compareCodeUnits(left.registration.id, right.registration.id),
        )
        .map((inspection) => withResourceWarnings(publicSourceInspection(inspection), kept)),
      ...(uses.length === 0 ? {} : { takenGeneratedNames: uses.map(({ taken }) => taken) }),
      unhealthySources,
      declarations: kept.declarations,
    },
    inspections,
  );
});

/**
 * `catalog` with the bundle-provided sources that `inspections` marks as `unusedBundle`, which hold
 * no name, and the name clashes and taken generated names of its sources that leaves. The catalog
 * resolved from the sources marks them so, and a snapshot whose state uses other bundle revisions
 * than the one it reuses the catalog of marks them again from its inspections, without resolving
 * the catalog again: both derive what a bundle's skills hold from the same marks.
 */
export const withUnusedBundleSources = (
  catalog: ResolvedCatalog,
  inspections: ReadonlyArray<DeclaredSourceInspection>,
): ResolvedCatalog => {
  const unused = inspections.flatMap(({ unusedBundle, registration }) =>
    unusedBundle === true ? [registration.id] : [],
  );
  const {
    unusedBundleSources: _unused,
    nameClashes: _clashes,
    takenGeneratedNames: taken = [],
    ...rest
  } = catalog;
  const marked = { ...rest, ...(unused.length === 0 ? {} : { unusedBundleSources: unused }) };
  // A built-in source holds its names first: the fix of a clash with it names the other side.
  const clashes = nameClashes(marked, (id) =>
    marked.sources.some(
      ({ origin, registration }) => registration.id === id && origin !== "builtin",
    ),
  );
  const isBundle = (id: string) =>
    marked.sources.some(
      ({ origin, registration }) => registration.id === id && origin === "bundle",
    );
  // A bundle's skill that takes a generated name stays in the catalog, and takes it only while
  // something uses its revision.
  const generated = [
    ...taken.filter(({ resource }) => isBundle(resource.sourceRegistrationId) === false),
    ...generatedNameTakers(
      marked.sources,
      marked.entries.filter((entry) => isEntryOfKind(entry, "skill")),
      ({ origin, registration }) =>
        origin === "bundle" && unused.includes(registration.id) === false,
    ),
  ];
  return {
    ...marked,
    ...(clashes.length === 0 ? {} : { nameClashes: clashes }),
    ...(generated.length === 0 ? {} : { takenGeneratedNames: generated }),
  };
};

/**
 * A healthy source with the warnings only its resources in the catalog tell, after those of its
 * declaration: what its guidance skill's description shortens, read from the skill names it holds
 * as the guidance skill is rendered from them, and each agent whose description passes the limit
 * of a skill's, which stays in the catalog and linked.
 */
const withResourceWarnings = (
  source: SourceInspection,
  catalog: Pick<Catalog, "entries" | "declarations">,
): SourceInspection => {
  if (source.status === "unhealthy") return source;
  const { id } = source.registration;
  const guided = guidanceSkillOf(source);
  const warnings = [
    ...(source.warnings ?? []),
    ...(guided === undefined
      ? []
      : guidanceShortenedWarnings({
          label: guided.label,
          guidance: guided.guidance,
          ...(source.description === undefined ? {} : { description: source.description }),
          skills: sourceResourceNames(catalog, id).skills,
        })),
    ...catalog.entries.flatMap((entry) =>
      isEntryOfKind(entry, "agent") && entry.sourceRegistrationId === id
        ? agentDescriptionWarnings({
            name: entry.address.name,
            path: entry.filePath,
            description: entry.description,
          })
        : [],
    ),
  ];
  return warnings.length === 0 ? source : { ...source, warnings };
};

/**
 * A skill or agent that a command would add, or that the state holds, while another holds its
 * name: names are unique across Tack's sources and the skills it generates. A skill that takes a
 * generated skill's name stops every command that links, since its link and the generated skill's
 * would take the same place in every harness folder; a command that adds a resource whose name
 * another resource holds writes nothing.
 */
export class ResourceNameTakenError extends Schema.TaggedError<ResourceNameTakenError>()(
  "ResourceNameTakenError",
  {
    code: Schema.Literal(resourceNameTakenCode),
    /** Each reported as its own error, with its own message. */
    uses: Schema.NonEmptyArray(ResourceNameTakenSchema),
    /** The source being added and its guidance skill's name, which a skill may take. */
    guided: Schema.optionalKey(GuidedSourceNameSchema),
  },
) {}

/** Fails with {@link ResourceNameTakenError} for `uses`, unless there is none. */
const refuseUses = (uses: ReadonlyArray<ResourceNameTaken>, guided?: GuidedSourceName) => {
  const [first, ...rest] = uses;
  return first === undefined
    ? Effect.void
    : Effect.fail(
        new ResourceNameTakenError({
          code: resourceNameTakenCode,
          uses: [first, ...rest],
          ...(guided === undefined ? {} : { guided }),
        }),
      );
};

/**
 * Fails with {@link ResourceNameTakenError} when `catalog` holds a skill that takes the name of a
 * skill Tack generates, before a command plans or writes any link; a catalog without one passes.
 * `guided` is the source being added, when it gets a guidance skill, so a registered skill that
 * takes its name names it.
 */
export const refuseTakenGeneratedNames = (
  catalog: Pick<Catalog, "takenGeneratedNames">,
  guided?: GuidedSourceName,
) => refuseUses(catalog.takenGeneratedNames ?? [], guided);

/** Whether a skill or agent shares its address with another of its source, which quarantines both. */
const isDuplicate = (quarantine: CatalogQuarantine) =>
  quarantine.code === addressDuplicateCodes.skill ||
  quarantine.code === addressDuplicateCodes.other;

/** What the name rules read of a catalog. */
type NamingCatalog = Pick<Catalog, "entries" | "quarantined" | "sources" | "unusedBundleSources">;

/**
 * Every skill and agent of `catalog` that holds its name, by its name, its source's label, folder
 * and origin, and its path: each entry, and each one a duplicate of its address in its own source
 * quarantines, in the catalog's order. A bundle-provided source that nothing uses holds no name, so
 * none of its resources is among them.
 */
export const namedResourcesOf = (catalog: NamingCatalog): ReadonlyArray<NamedResource> => {
  const unused = new Set(catalog.unusedBundleSources);
  const named = (
    kind: NamedResource["kind"] | undefined,
    name: string,
    source: { readonly sourceRegistrationId: string; readonly sourcePath: string },
    path: string,
  ): ReadonlyArray<NamedResource> => {
    if (kind === undefined || unused.has(source.sourceRegistrationId)) return [];
    const origin = catalog.sources?.find(
      ({ registration }) => registration.id === source.sourceRegistrationId,
    )?.origin;
    return [
      {
        kind,
        name,
        source: sourceQualifier(catalog, source.sourceRegistrationId),
        sourcePath: source.sourcePath,
        sourceRegistrationId: source.sourceRegistrationId,
        path,
        ...(origin === undefined ? {} : { origin }),
      },
    ];
  };
  const kindOf = (kind: string) => (kind === "skill" || kind === "agent" ? kind : undefined);
  return [
    ...catalog.entries.flatMap((entry) =>
      named(kindOf(entry.address.kind), entry.address.name, entry, entryRootPath(entry)),
    ),
    ...catalog.quarantined.flatMap((quarantine) =>
      quarantine.address === undefined || isDuplicate(quarantine) === false
        ? []
        : named(
            kindOf(quarantine.address.kind),
            quarantine.address.name,
            quarantine,
            // A duplicate's quarantine holds the skill's folder, and the file of another kind.
            quarantine.address.kind === "skill"
              ? quarantine.directoryPath
              : // Coverage skip: a duplicate's quarantine always holds its file.
                /* v8 ignore next -- @preserve */
                (quarantine.filePath ?? quarantine.directoryPath),
          ),
    ),
  ];
};

/**
 * Each skill and agent of the sources `isAdded` picks out of `catalog` whose name another skill or
 * agent of its kind holds: the first of that name, the sources present before the added ones, that
 * `mayHold` lets hold it against that resource. By default any does: one of another source, the
 * built-in ones included, or another of its own source. The names of the skills Tack generates are
 * left to {@link refuseTakenGeneratedNames}.
 */
const takenResourceNames = (
  catalog: NamingCatalog,
  isAdded: (sourceRegistrationId: string) => boolean,
  mayHold: (resource: NamedResource, other: NamedResource) => boolean = () => true,
): ReadonlyArray<ResourceNameTaken> => {
  const resources = namedResourcesOf(catalog);
  const added = resources.filter(({ sourceRegistrationId }) => isAdded(sourceRegistrationId));
  // The sources present hold their names before the added ones.
  const byName = Map.groupBy(
    [...resources.filter((resource) => added.includes(resource) === false), ...added],
    kindAndNameKey,
  );
  const generated = nameHolders([]);
  return added.flatMap((resource) => {
    const key = kindAndNameKey(resource);
    // A resource holds its own name, whatever its source: a folder two nested sources share too.
    const holder = byName
      .get(key)
      ?.find((other) => other.path === resource.path || mayHold(resource, other));
    return holder === undefined || holder.path === resource.path || generated.has(key)
      ? []
      : [{ resource, holder: { _tag: "resource", resource: holder } as const }];
  });
};

/**
 * Each name clash of the sources `isChecked` picks out of `catalog`: a skill or agent whose name a
 * resource of another source holds, by {@link takenResourceNames}, which a later pull or edit
 * brought and every command that reads the sources reports as an error. Two of one name in one
 * source are the duplicates their quarantine reports. Two sources that bundles provide share names
 * as revisions of one bundle do, kept side by side for recovery, so they never clash with each
 * other: the holder of a bundle's resource is the first resource of its name that no bundle
 * provides, wherever the sources of bundles come in the catalog. A bundle's source that nothing
 * uses neither holds a name nor clashes, by {@link namedResourcesOf}.
 */
export const nameClashes = (
  catalog: NamingCatalog,
  isChecked: (sourceRegistrationId: string) => boolean,
) =>
  takenResourceNames(
    catalog,
    isChecked,
    (resource, other) =>
      other.sourceRegistrationId !== resource.sourceRegistrationId &&
      (resource.origin !== "bundle" || other.origin !== "bundle"),
  );

/**
 * Fails with {@link ResourceNameTakenError} when a skill or agent of the sources `isAdded` picks
 * out of `catalog` takes a name another holds, before a command writes anything.
 */
export const refuseTakenNames = (
  catalog: NamingCatalog,
  isAdded: (sourceRegistrationId: string) => boolean,
) => refuseUses(takenResourceNames(catalog, isAdded));

/**
 * Adds what each source's declarations contribute to the catalog's source inspections. It reads
 * the same declarations and resources as the catalog and changes nothing.
 */
export const inspectSourcesWithDeclarations = (catalog: Catalog) =>
  (catalog.sources ?? []).map((source): SourceDeclarationsView =>
    source.status === "healthy"
      ? { ...source, declarations: sourceDeclarations(catalog, source.registration.id) }
      : source,
  );
