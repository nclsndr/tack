import {
  renamableGuidedSource,
  renamedSourcesCheck,
  resourceNameTakenCode,
  resourceNameTakenMessage,
  type GuidedSourceName,
  type ResourceNameTaken,
} from "../../domain/sources/catalog-schema.ts";
import {
  labelClashCode,
  type SourceLabelIssueSchema,
  type SourceRegistration,
} from "../../domain/sources/source-schema.ts";
import { sourceGuidanceWarnings } from "../../domain/sources/source-guidance.ts";
import type { PublicOutcome } from "./public-outcome.ts";

/**
 * One error per skill or agent whose name another holds, each naming the resource, its holder and
 * the fix. A command that refuses and one that reports the taken names word them the same. Of the
 * skills that take a generated skill's name, which no command links past, `next` is the check of
 * their sources, to run after the rename. A skill that takes the name of the guidance skill of
 * `guided`, a source being added, names renaming that source as the other fix, and the check is of
 * that source, which fails until either is done.
 */
export const nameTakenReport = (
  uses: ReadonlyArray<ResourceNameTaken>,
  guided?: GuidedSourceName,
) => {
  const fixes = uses.map((taken) => ({ taken, renamable: renamableGuidedSource(taken, guided) }));
  const generated = fixes.filter(({ taken }) => taken.holder._tag === "generated");
  return {
    diagnostics: fixes.map(({ taken, renamable }) => ({
      code: resourceNameTakenCode,
      message: resourceNameTakenMessage(taken, renamable === undefined ? {} : { renamable }),
      severity: "error" as const,
      details: { subject: { ...taken.resource }, holder: { ...taken.holder } },
    })),
    next:
      generated.length === 0
        ? []
        : [
            renamedSourcesCheck(
              generated.map(({ taken, renamable }) => renamable ?? taken.resource.sourcePath),
            ),
          ],
  };
};

/**
 * One error per label that sources declare together: each of them has none. Every sharer carries
 * the same issue, which names them all, so it is reported once, with each sharer in its details.
 */
const labelClashDiagnostics = (
  sources: ReadonlyArray<{
    readonly registration: SourceRegistration;
    readonly labelIssues?: ReadonlyArray<typeof SourceLabelIssueSchema.Type>;
  }>,
) => {
  const sharers = Map.groupBy(
    sources.flatMap(({ registration, labelIssues = [] }) =>
      labelIssues.map(({ message }) => ({ message, registration })),
    ),
    ({ message }) => message,
  );
  return [...sharers].map(([message, sharing]) => ({
    code: labelClashCode,
    message,
    severity: "error" as const,
    details: {
      sources: sharing.map(({ registration }) => ({
        sourceRegistrationId: registration.id,
        sourcePath: registration.canonicalPath,
      })),
    },
  }));
};

/**
 * Adds to the outcome of a command that reads every source a warning per warning about their
 * guidance: past a limit, shortened in its guidance skill, or without one. Its classification and
 * exit code stay as they are.
 */
export const withGuidanceWarnings = (
  outcome: PublicOutcome,
  sources: Parameters<typeof sourceGuidanceWarnings>[0],
): PublicOutcome => {
  const warnings = sourceGuidanceWarnings(sources);
  return warnings.length === 0
    ? outcome
    : { ...outcome, diagnostics: [...outcome.diagnostics, ...warnings] };
};

/**
 * Adds to the outcome of a command that reads the sources an error per skill that takes the name
 * of a generated one, per skill or agent whose name a resource of another source holds, and per
 * label that sources share; the command still reports everything else. An error makes a
 * successful outcome partial, so the command exits 1.
 */
export const withSourceErrors = (
  outcome: PublicOutcome,
  catalog: {
    readonly takenGeneratedNames?: ReadonlyArray<ResourceNameTaken> | undefined;
    readonly sharedResourceNames?: ReadonlyArray<ResourceNameTaken> | undefined;
    readonly sources?: Parameters<typeof labelClashDiagnostics>[0] | undefined;
  },
): PublicOutcome => {
  const uses = nameTakenReport([
    ...(catalog.takenGeneratedNames ?? []),
    ...(catalog.sharedResourceNames ?? []),
  ]);
  const diagnostics = [...uses.diagnostics, ...labelClashDiagnostics(catalog.sources ?? [])];
  if (diagnostics.length === 0) return outcome;
  return {
    ...outcome,
    classification: outcome.classification === "success" ? "partial" : outcome.classification,
    diagnostics: [...outcome.diagnostics, ...diagnostics],
    ...(outcome.next === undefined && uses.next.length === 0
      ? {}
      : { next: [...(outcome.next ?? []), ...uses.next] }),
  };
};
