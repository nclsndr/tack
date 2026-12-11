import {
  renamableGuidedSource,
  reservedNameUseCheck,
  reservedNameUseMessage,
  skillNameReservedCode,
  type GuidedSourceName,
  type ReservedNameUse,
} from "../../domain/sources/catalog-schema.ts";
import {
  isLabelClash,
  type SourceLabelIssueSchema,
  type SourceRegistration,
} from "../../domain/sources/source-schema.ts";
import type { PublicOutcome } from "./public-outcome.ts";

/**
 * One error per source skill named like a skill Tack generates, each naming the skill, its source,
 * the generated skill and the fix, and the check of those sources, to run after the rename. A
 * command that refuses and one that reports the reserved-name uses word them the same. A skill
 * that takes the name of the guidance skill of `guided`, a source being added, names renaming
 * that source as the other fix, and the check is of that source, which fails until either is done.
 */
export const reservedNameUseReport = (
  uses: ReadonlyArray<ReservedNameUse>,
  guided?: GuidedSourceName,
) => {
  const fixes = uses.map((use) => ({ use, renamable: renamableGuidedSource(use, guided) }));
  return {
    diagnostics: fixes.map(({ use, renamable }) => ({
      code: skillNameReservedCode,
      message: reservedNameUseMessage(use, renamable),
      severity: "error" as const,
      details: { subject: { ...use } },
    })),
    next:
      uses.length === 0
        ? []
        : [reservedNameUseCheck(fixes.map(({ use, renamable }) => renamable ?? use.sourcePath))],
  };
};

/** One error per source that lost its label to a source registered before it. */
const labelClashDiagnostics = (
  sources: ReadonlyArray<{
    readonly registration: SourceRegistration;
    readonly labelIssues?: ReadonlyArray<typeof SourceLabelIssueSchema.Type>;
  }>,
) =>
  sources.flatMap(({ registration, labelIssues = [] }) =>
    labelIssues.filter(isLabelClash).map((issue) => ({
      code: issue.code,
      message: issue.message,
      severity: "error" as const,
      details: { sourceRegistrationId: registration.id, sourcePath: registration.canonicalPath },
    })),
  );

/**
 * Adds to the outcome of a command that reads the sources an error per skill named like a
 * generated one and per source that lost its label to an earlier one; the command still reports
 * everything else. An error makes a successful outcome partial, so the command exits 1.
 */
export const withSourceErrors = (
  outcome: PublicOutcome,
  catalog: {
    readonly reservedNameUses?: ReadonlyArray<ReservedNameUse> | undefined;
    readonly sources?: Parameters<typeof labelClashDiagnostics>[0] | undefined;
  },
): PublicOutcome => {
  const uses = reservedNameUseReport(catalog.reservedNameUses ?? []);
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
