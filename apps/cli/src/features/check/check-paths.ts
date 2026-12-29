import { Effect, Path } from "effect";
import { SecureRandom } from "effect/crypto";
import {
  makeCheckReport,
  type CheckFinding,
  type CheckItem,
} from "../../domain/check/check-schema.ts";
import { emptyState } from "../../domain/state/state-schema.ts";
import type { SourceRegistration } from "../../domain/sources/source-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { makeCommandSnapshot } from "../snapshot/command-snapshot.ts";
import { checkSource, declaredRows } from "../sources/source-check.ts";
import { stageSourceLabels } from "../sources/source.ts";
import { profileDeclarations } from "../sources/profile-declarations.ts";
import { checkProfileInContext } from "../profiles/profile-check.ts";
import { inspectBundle } from "../profiles/bundle-check.ts";
import { type CheckInput, documentationFiles } from "./path-discovery.ts";
import { locateFinding } from "./finding-location.ts";
import type { DocumentRule, ResourceRule } from "../extensions/slot-contract.ts";
import { declaredEntryOf } from "../extensions/slot-input.ts";
import { declarationFileName } from "../sources/declaration-file.ts";
import { unresolvedDependencyEdges } from "../../domain/choices/dependency-resolution.ts";
import { dependencyEdgeFindings } from "./dependency-edges.ts";
import { pickReferenceFor } from "../../domain/references/resource-reference.ts";

/**
 * Checks sources, profiles and bundles as one authoring scope; never reads StateStore. The
 * registrations it is given, read by the caller for a target named by label or ID, resolve
 * companion sources; every other folder joins the scope without registration.
 */
export const runChecks = Effect.fn("check.runChecks")(function* (
  inputs: ReadonlyArray<CheckInput>,
  options: {
    /** The rules of the enabled extensions for each Markdown document; none runs without them. */
    readonly documentationDetectors?: ReadonlyArray<DocumentRule>;
    /** The rules of the enabled extensions for each declared resource; none runs without them. */
    readonly resourceRules?: ReadonlyArray<ResourceRule>;
    /** The registered sources, when a target named one by label or registration ID. */
    readonly registrations?: ReadonlyArray<SourceRegistration>;
    /** The sources of the state, whose generated skills' names a checked skill must not take. */
    readonly stateSources?: ReadonlyArray<DeclaredSourceInspection>;
  } = {},
) {
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const registered = options.registrations ?? [];
  const folders = [
    ...new Set(
      inputs.flatMap((input) =>
        input.kind === "source" || input.kind === "profiles"
          ? [input.path]
          : input.owner === undefined
            ? []
            : [input.owner],
      ),
    ),
  ].filter((folder) => registered.some(({ canonicalPath }) => canonicalPath === folder) === false);
  const base = emptyState();
  const registrations = [
    ...registered,
    ...(yield* Effect.forEach(folders, (directory) =>
      random.uuidV4().pipe(Effect.map((id) => ({ id, canonicalPath: directory }))),
    )),
  ];
  const snapshot =
    registrations.length === 0
      ? undefined
      : yield* makeCommandSnapshot({ ...base, data: { ...base.data, sources: registrations } });
  const sources: ReadonlyArray<DeclaredSourceInspection> =
    snapshot === undefined ? [] : yield* snapshot.sourceInspections;
  const catalog = snapshot === undefined ? undefined : yield* snapshot.catalog;
  // Every healthy source of the check staged among the sources of the state at once, so a label
  // that targets share with each other and with registered sources is one clash naming them all,
  // and a target not registered is named by its folder, without an ID.
  const stateSources = options.stateSources ?? [];
  const { staged: labelled } = stageSourceLabels(
    stateSources,
    sources.flatMap((source) =>
      source.status === "healthy"
        ? [{ canonicalPath: source.registration.canonicalPath, declaration: source.declaration }]
        : [],
    ),
  );
  const unresolvedEdges = catalog === undefined ? [] : unresolvedDependencyEdges(catalog);
  const checks: CheckItem[] = [];
  const findings: CheckFinding[] = [];
  const seen = new Set<string>();
  const detectors = options.documentationDetectors ?? [];
  const addFindings = (found: ReadonlyArray<Parameters<typeof locateFinding>[0]>) =>
    Effect.forEach(found, (finding) =>
      locateFinding(finding).pipe(
        Effect.map((located) => {
          findings.push(located);
        }),
      ),
    );
  const firstVisit = (kind: CheckItem["kind"], file: string) => {
    const key = `${kind}:${file}`;
    if (seen.has(key) === true) return false;
    seen.add(key);
    return true;
  };
  const readFailure = (file: string, code: string, message: string) => {
    findings.push({ code, severity: "error", file, line: 1, message });
  };
  const profile = Effect.fnUntraced(function* (file: string, ownerPath?: string) {
    if (firstVisit("profile", file) === false) return;
    const source = sources.find((candidate) => candidate.registration.canonicalPath === ownerPath);
    if (source?.status !== "healthy" || catalog === undefined) {
      checks.push({ kind: "profile", path: file, details: [] });
      readFailure(
        file,
        "check-profile-source",
        "A profile needs a healthy owning tack.yaml source. Check it by SOURCE:PROFILE, or add its source folder and its companion sources as targets.",
      );
      return;
    }
    const profileDeclaration = profileDeclarations(
      source.registration.canonicalPath,
      source.declaration,
    ).declarations.find(
      (candidate) => path.join(source.registration.canonicalPath, candidate.path) === file,
    );
    if (profileDeclaration === undefined) {
      checks.push({ kind: "profile", path: file, details: [] });
      readFailure(
        file,
        "profile-undeclared",
        "This profile file is not declared by its source. Add its name/path to the tack.yaml profiles list.",
      );
      return;
    }
    const report = yield* checkProfileInContext(
      {
        source: {
          canonicalPath: source.registration.canonicalPath,
          declaration: source.declaration,
        },
        registration: source.registration,
        catalog,
      },
      profileDeclaration.name,
    );
    checks.push({
      kind: "profile",
      path: file,
      details: [
        `Structure: ${report.structural} · Source linkage: ${report.linkage}`,
        `Direct members (${report.direct.length})`,
        ...report.direct.map((address) => pickReferenceFor(catalog, address)),
        `Required dependencies (${report.required.length})`,
        ...report.required.map((address) => pickReferenceFor(catalog, address)),
      ],
    });
    yield* addFindings(
      report.findings.map((finding) =>
        finding.code === "profile-source-unregistered" && registered.length === 0
          ? {
              ...finding,
              message: finding.message.replace(
                "not registered and healthy.",
                "not present and healthy among these check targets.",
              ),
              remedy:
                "Add the companion source folder as another target, or name the profile by SOURCE:PROFILE to resolve its registered companions. A check of paths reads no registration; applying the profile still needs them registered.",
            }
          : finding,
      ),
    );
  });
  const documents = Effect.fnUntraced(function* (input: string) {
    yield* Effect.gen(function* () {
      const files = yield* documentationFiles(input);
      if (files.length === 0)
        checks.push({ kind: "docs", path: input, details: ["No Markdown documents found."] });
      for (const file of files) {
        const observations = yield* Effect.forEach(detectors, (detector) => detector.inspect(file));
        checks.push({
          kind: "docs",
          path: file,
          details: observations.flatMap((observation) => observation.details),
        });
        findings.push(...observations.flatMap((observation) => observation.findings));
      }
    }).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          checks.push({ kind: "docs", path: input, details: [] });
          readFailure(input, "check-docs-read", error.message);
        }),
      ),
    );
  });
  // The folders checked that the state does not hold, each present beside the others: a skill or
  // agent name two of them share is reported as one the state holds.
  const targets = sources.filter(
    ({ registration }) =>
      folders.includes(registration.canonicalPath) &&
      stateSources.every(
        (state) => state.registration.canonicalPath !== registration.canonicalPath,
      ),
  );
  const observeSource = Effect.fnUntraced(function* (directory: string) {
    if (firstVisit("source", directory) === false) return;
    const report = yield* checkSource(directory, [
      ...stateSources,
      ...targets.filter(({ registration }) => registration.canonicalPath !== directory),
    ]);
    checks.push({
      kind: "source",
      path: directory,
      details: Object.entries(report.counts).map(([kind, count]) => `${kind}: ${count}`),
    });
    yield* addFindings(report.findings);
    const inspected = sources.find(
      (candidate) => candidate.registration.canonicalPath === directory,
    );
    if (inspected?.status !== "healthy" || catalog === undefined) return;
    const labelIssues = labelled
      .filter(({ inspection }) => inspection.registration.canonicalPath === directory)
      .flatMap(({ inspection }) => inspection.labelIssues ?? []);
    for (const issue of labelIssues)
      readFailure(path.join(directory, declarationFileName), issue.code, issue.message);
    findings.push(
      ...(yield* dependencyEdgeFindings(
        unresolvedEdges.filter(
          (edge) => edge.requester.sourceRegistrationId === inspected.registration.id,
        ),
        inspected.label ?? directory,
      )),
    );
    const declared = profileDeclarations(directory, inspected.declaration);
    for (const profileDeclaration of declared.declarations)
      yield* profile(path.join(directory, profileDeclaration.path), directory);
    const entries = declaredRows(catalog, inspected.registration.id, inspected.declaration).flatMap(
      ({ field, holds }) =>
        catalog.entries.filter(holds).map((entry) => ({
          ...declaredEntryOf(entry),
          file: path.join(directory, declarationFileName),
          field,
        })),
    );
    for (const rule of options.resourceRules ?? [])
      for (const entry of entries.filter(({ kind }) => kind === rule.kind))
        yield* addFindings(yield* rule.inspect(entry));
    for (const { kind, directoryPath } of entries)
      if (kind === "docs") yield* documents(directoryPath);
  });
  const bundle = Effect.fnUntraced(function* (file: string) {
    if (firstVisit("bundle", file) === false) return;
    yield* inspectBundle(file).pipe(
      Effect.map((archive) => {
        checks.push({
          kind: "bundle",
          path: file,
          details: [
            `Bundle version ${archive.manifest.version} · ${archive.manifest.identity}`,
            `Profile ${archive.manifest.profile.name}`,
            ...archive.manifest.sources.flatMap((source) =>
              source.resources.map(
                (resource) =>
                  `${resource.direct === true ? "direct" : "required"} ${source.name ?? source.key}:${resource.kind}:${resource.name}`,
              ),
            ),
            `Exact payload (${archive.manifest.files.length} files/directories)`,
          ],
        });
      }),
      Effect.catch((error) =>
        Effect.sync(() => {
          checks.push({ kind: "bundle", path: file, details: [] });
          readFailure(file, "code" in error ? error.code : "check-bundle-invalid", error.message);
        }),
      ),
    );
  });
  /** Every profile a source declares, without the rest of the source. */
  const profilesOf = Effect.fnUntraced(function* (directory: string) {
    const inspected = sources.find(
      (candidate) => candidate.registration.canonicalPath === directory,
    );
    if (inspected?.status !== "healthy") {
      checks.push({ kind: "source", path: directory, details: [] });
      readFailure(
        path.join(directory, declarationFileName),
        "check-profile-source",
        "The source is not healthy, so its profiles cannot be read. Run tack source check on it to see why.",
      );
      return;
    }
    const declared = profileDeclarations(directory, inspected.declaration);
    yield* addFindings(declared.findings);
    // Declarations left out for a finding are not zero profiles.
    if (declared.declarations.length === 0)
      checks.push({
        kind: "source",
        path: directory,
        details: declared.findings.length === 0 ? ["Profiles (0)"] : [],
      });
    for (const profileDeclaration of declared.declarations)
      yield* profile(path.join(directory, profileDeclaration.path), directory);
  });
  for (const input of inputs) {
    findings.push(...input.findings);
    // Neither holds anything to read: its finding says why.
    if (input.kind === "path" || input.kind === "undeclared")
      checks.push({
        kind: input.kind === "path" ? "path" : "source",
        path: input.path,
        details: [],
      });
    else if (input.kind === "source") yield* observeSource(input.path);
    else if (input.kind === "profiles") yield* profilesOf(input.path);
    else if (input.kind === "profile") yield* profile(input.path, input.owner);
    else yield* bundle(input.path);
  }
  return makeCheckReport(checks, findings);
});
