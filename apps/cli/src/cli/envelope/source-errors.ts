import {
  renamableGuidedSource,
  renamedSourcesCheck,
  resourceNameTakenCode,
  resourceNameTakenMessage,
  type GuidedSourceName,
  type ResourceNameTaken,
} from "../../domain/sources/catalog-schema.ts";
import type {
  SourceLabelIssueSchema,
  SourceRegistration,
} from "../../domain/sources/source-schema.ts";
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

/** One error per source that has no label because another source declares it too. */
const labelClashDiagnostics = (
  sources: ReadonlyArray<{
    readonly registration: SourceRegistration;
    readonly labelIssues?: ReadonlyArray<typeof SourceLabelIssueSchema.Type>;
  }>,
) =>
  sources.flatMap(({ registration, labelIssues = [] }) =>
    labelIssues.map((issue) => ({
      code: issue.code,
      message: issue.message,
      severity: "error" as const,
      details: { sourceRegistrationId: registration.id, sourcePath: registration.canonicalPath },
    })),
  );

/**
 * Adds to the outcome of a command that reads the sources an error per skill that takes the name
 * of a generated one and per source that shares its label with another; the command still reports
 * everything else. An error makes a successful outcome partial, so the command exits 1.
 */
export const withSourceErrors = (
  outcome: PublicOutcome,
  catalog: {
    readonly takenGeneratedNames?: ReadonlyArray<ResourceNameTaken> | undefined;
    readonly sources?: Parameters<typeof labelClashDiagnostics>[0] | undefined;
  },
): PublicOutcome => {
  const uses = nameTakenReport(catalog.takenGeneratedNames ?? []);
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
