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
  labelClashes,
  type SourceLabelIssueSchema,
  type SourceRegistration,
} from "../../domain/sources/source-schema.ts";
import { sourceLengthWarnings } from "../../domain/sources/source-guidance.ts";
import type { PublicOutcome } from "./public-outcome.ts";

/**
 * One error per skill or agent whose name another holds, each naming the resource, its holder and
 * the fix. A command that refuses and one that reports the taken names word them the same. Of the
 * skills that take a generated skill's name, which no command links past, `next` is the check of
 * their sources, to run after the rename. A skill that takes the name of the guidance skill of
 * `guided`, a source being added, names renaming that source as the other fix, and the check is of
 * that source, which fails until either is done. `registered` says that the state holds the clashes,
 * where a command that refuses may add one of the sources.
 */
export const nameTakenReport = (
  uses: ReadonlyArray<ResourceNameTaken>,
  { guided, registered = false }: { guided?: GuidedSourceName; registered?: boolean } = {},
) => {
  const fixes = uses.map((taken) => ({ taken, renamable: renamableGuidedSource(taken, guided) }));
  const generated = fixes.filter(({ taken }) => taken.holder._tag === "generated");
  return {
    diagnostics: fixes.map(({ taken, renamable }) => ({
      code: resourceNameTakenCode,
      message: resourceNameTakenMessage(taken, {
        registered,
        ...(renamable === undefined ? {} : { renamable }),
      }),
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
 * One error per label that sources declare together, by {@link labelClashes}: each of them has
 * none. It names the label and each sharer in its details.
 */
const labelClashDiagnostics = (
  sources: ReadonlyArray<{
    readonly registration: SourceRegistration;
    readonly labelIssues?: ReadonlyArray<typeof SourceLabelIssueSchema.Type>;
  }>,
) =>
  labelClashes(
    sources.flatMap(({ registration, labelIssues = [] }) =>
      labelIssues.map(({ label, message }) => ({ label, message, sharer: registration })),
    ),
  ).map(({ label, message, sharers }) => ({
    code: labelClashCode,
    message,
    severity: "error" as const,
    details: {
      label,
      sources: sharers.map((registration) => ({
        sourceRegistrationId: registration.id,
        sourcePath: registration.canonicalPath,
      })),
    },
  }));

/**
 * Adds to the outcome of a command that reads the sources a warning per warning about their text
 * past a limit: guidance past a limit, shortened in its guidance skill or without one, and an
 * agent's description. Its classification and exit code stay as they are.
 */
export const withLengthWarnings = (
  outcome: PublicOutcome,
  sources: Parameters<typeof sourceLengthWarnings>[0],
): PublicOutcome => {
  const warnings = sourceLengthWarnings(sources);
  return warnings.length === 0
    ? outcome
    : { ...outcome, diagnostics: [...outcome.diagnostics, ...warnings] };
};

/**
 * Adds to the outcome of a command that reads the sources an error per skill that takes the name
 * of a generated one, per name clash, and per label that sources share; the command still reports
 * everything else. An error makes a successful outcome partial, so the command exits 1.
 */
export const withSourceErrors = (
  outcome: PublicOutcome,
  catalog: {
    readonly takenGeneratedNames?: ReadonlyArray<ResourceNameTaken> | undefined;
    readonly nameClashes?: ReadonlyArray<ResourceNameTaken> | undefined;
    readonly sources?: Parameters<typeof labelClashDiagnostics>[0] | undefined;
  },
): PublicOutcome => {
  const uses = nameTakenReport(
    [...(catalog.takenGeneratedNames ?? []), ...(catalog.nameClashes ?? [])],
    { registered: true },
  );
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
