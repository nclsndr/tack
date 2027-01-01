import { Effect, Path } from "effect";
import { resourceKinds } from "../../domain/resources/kinds.ts";
import type { SourceCheckReport, SourceFinding } from "../../domain/sources/source-check.ts";
import { compareCodeUnits } from "@tackup/definitions";
import { nameClashes, resolveCatalog } from "./catalog.ts";
import type { SourceDeclaration } from "../../domain/sources/source-schema.ts";
import { Source, stageSourceLabels } from "./source.ts";
import { checkProfileDeclarations } from "./profile-files.ts";
import { declarationFileName } from "./declaration-file.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { hookScriptFindings } from "./hook-scripts.ts";
import {
  isEntryOfKind,
  renamableGuidedSource,
  resourceNameTakenCode,
  resourceNameTakenMessage,
  sourceDeclarations,
  type Catalog,
  type CatalogEntry,
} from "../../domain/sources/catalog-schema.ts";

/** The registration ID a checked source not registered yet takes in the catalog it is staged in. */
const unregisteredCheckId = "00000000-0000-4000-8000-000000000000";

/**
 * Inspects a directory through catalog discovery without registration or network. `stateSources`
 * holds the sources present, the built-in ones included: its skills must not take the names of the
 * skills Tack generates for them, nor theirs the name of its guidance skill, nor
 * `tack-user-resources`.
 */
export const checkSource = Effect.fn("sources.checkSource")(function* (
  sourcePath: string,
  stateSources: ReadonlyArray<DeclaredSourceInspection> = [],
) {
  const sourceService = yield* Source;
  const path = yield* Path.Path;
  const source = yield* sourceService.validate(sourcePath).pipe(
    Effect.map((value) => ({ value })),
    Effect.catch((error) => Effect.succeed({ error })),
  );
  if ("error" in source) {
    const error = source.error;
    const root = "sourcePath" in error ? error.sourcePath : path.resolve(sourcePath);
    const file = "path" in error ? error.path : path.join(root, declarationFileName);
    // A declaration that does not decode reports each of its issues at its own field and line.
    const issues = ("issues" in error ? error.issues : undefined) ?? [{ message: error.message }];
    return {
      kind: "source-check",
      sourcePath: path.resolve(sourcePath),
      counts: noResources,
      findings: issues.map((issue) => ({ ...issue, code: error.code, severity: "error", file })),
    } satisfies SourceCheckReport;
  }
  const { entries, findings } = yield* inspectValidatedSource(source.value, stateSources);
  return {
    kind: "source-check",
    sourcePath: source.value.canonicalPath,
    counts: entries.reduce(
      (total, entry) => ({ ...total, [entry.kind]: total[entry.kind] + entry.resources.length }),
      noResources,
    ),
    findings: [...findings, ...entries.flatMap((entry) => entry.findings)],
  } satisfies SourceCheckReport;
});

const noResources = { skill: 0, agent: 0, hook: 0, script: 0, docs: 0 };

/**
 * What a validated declaration holds, as `tack source check` reports it: each entry with what it finds,
 * and the findings of the declaration as a whole: its profile declarations, the warnings of its
 * declaration, then those its resources in the catalog tell, each in the file it concerns: an
 * agent's own file for its description. The declaration need not be on disk yet, as for one
 * submitted to `source add --config`.
 */
export const inspectValidatedSource = Effect.fnUntraced(function* (
  value: Effect.Success<ReturnType<Source["Service"]["validate"]>>,
  stateSources: ReadonlyArray<DeclaredSourceInspection> = [],
) {
  const path = yield* Path.Path;
  const inspected = yield* inspectDeclaration(value.canonicalPath, value.declaration, stateSources);
  const declarationFile = path.join(value.canonicalPath, declarationFileName);
  return {
    entries: inspected.entries,
    findings: [
      ...inspected.findings,
      ...(yield* checkProfileDeclarations(value.canonicalPath, value.declaration)),
      ...[...(value.warnings ?? []), ...inspected.warnings].map(
        ({ code, message, ...warning }): SourceFinding => ({
          code,
          message,
          severity: "warning",
          ...("field" in warning ? { field: warning.field } : {}),
          file: "path" in warning ? warning.path : declarationFile,
        }),
      ),
    ],
  };
});

/**
 * What a source's declaration holds, in file order: each entry with the `field` that names its
 * place in `tack.yaml`, such as `docs[1]`, and whether it `holds` a catalog entry.
 */
export const declaredRows = (
  catalog: Pick<Catalog, "declarations">,
  registrationId: string,
  declaration: SourceDeclaration,
) =>
  sourceDeclarations(catalog, registrationId).map((row, position, rows) => {
    const key = resourceKinds[row.kind].declarationKey;
    const index = rows.slice(0, position).filter(({ kind }) => kind === row.kind).length;
    return {
      row,
      field: Array.isArray(declaration[key]) ? `${key}[${index}]` : key,
      holds: (entry: CatalogEntry) =>
        entry.sourceRegistrationId === registrationId &&
        entry.address.kind === row.kind &&
        entry.declaredPath === row.path &&
        (row.name === undefined || entry.address.name === row.name),
    };
  });

/**
 * What each entry of a declaration finds through catalog discovery, in file order: the names of
 * the resources it puts in the catalog, and its problems as findings that name the entry's field.
 * A check and a declaration that `source add` proposes report entries the same way through it.
 * The declaration is staged among `stateSources` as `source add` stages it, so `findings` holds
 * each skill of another source that takes the name of its guidance skill, at its `name`, and
 * `warnings` what its resources in the catalog tell.
 */
export const inspectDeclaration = Effect.fnUntraced(function* (
  canonicalPath: string,
  declaration: SourceDeclaration,
  stateSources: ReadonlyArray<DeclaredSourceInspection> = [],
) {
  const path = yield* Path.Path;
  // A registered source keeps its registration, so its own skills never count against it.
  const registered = stateSources.find(
    (source) => source.registration.canonicalPath === canonicalPath,
  );
  const registrationId = registered?.registration.id ?? unregisteredCheckId;
  const { inspections, staged } = stageSourceLabels(stateSources, [
    { canonicalPath, declaration, registrationId },
  ]);
  const [guided] = staged.flatMap((one) => (one.guided === undefined ? [] : [one.guided]));
  const catalog = yield* resolveCatalog(inspections);
  const declarationFile = path.join(canonicalPath, declarationFileName);
  const generatedNames = (catalog.takenGeneratedNames ?? []).flatMap(
    (taken): ReadonlyArray<SourceFinding> => {
      const renamable = renamableGuidedSource(taken, guided);
      return renamable === undefined
        ? []
        : [
            {
              code: resourceNameTakenCode,
              message: resourceNameTakenMessage(taken, { renamable }),
              severity: "error",
              field: "name",
              file: declarationFile,
              candidatePath: taken.resource.path,
            },
          ];
    },
  );
  // A source not registered yet takes no name another source holds, as `source add` refuses it,
  // and a registered one has none another source holds since a later pull or edit. Two of one
  // name in the source itself are reported as the duplicates they are.
  const resourceNames = nameClashes(catalog, (id) => id === registrationId).map(
    (taken): SourceFinding => ({
      code: resourceNameTakenCode,
      // The holder of a bundle's name can be another folder this check names, not registered.
      message: resourceNameTakenMessage(taken, {
        registered: registered !== undefined && taken.resource.origin === undefined,
      }),
      severity: "error",
      file: declarationFile,
      candidatePath: taken.resource.path,
    }),
  );
  const findings = [...generatedNames, ...resourceNames];
  const declared = declaredRows(catalog, registrationId, declaration);
  const entries = yield* Effect.forEach(declared, ({ row, field, holds }) => {
    const resources = catalog.entries.filter(holds);
    const hooks = resources.filter((entry) => isEntryOfKind(entry, "hook"));
    return Effect.map(
      Effect.forEach(hooks, (hook) => hookScriptFindings(hook, field)),
      (scripts) => ({
        kind: row.kind,
        ...(row.path === undefined ? {} : { path: row.path }),
        ...(row.name === undefined ? {} : { name: row.name }),
        resources: resources.map((entry) => entry.address.name).sort(compareCodeUnits),
        findings: [
          ...row.problems.map((problem): SourceFinding => ({
            code: problem.code,
            message: problem.message,
            severity: "error",
            field,
            file:
              problem.code.startsWith("declaration-") || row.kind === "docs"
                ? declarationFile
                : (problem.candidatePath ?? declarationFile),
            ...(problem.candidatePath === undefined
              ? {}
              : { candidatePath: problem.candidatePath }),
          })),
          ...scripts.flat(),
        ],
      }),
    );
  });
  // The staged source holds no warning of its declaration, which the caller has: only those of
  // its resources in the catalog.
  const warnings =
    catalog.sources.find(({ registration }) => registration.id === registrationId)?.warnings ?? [];
  return { entries, findings, warnings };
});
