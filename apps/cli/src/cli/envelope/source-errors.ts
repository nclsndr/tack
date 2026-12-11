import {
  skillNameCollisionMessage,
  skillNameReservedCode,
  type SkillNameCollision,
} from "../../domain/sources/catalog-schema.ts";
import type {
  SourceLabelIssueSchema,
  SourceRegistration,
} from "../../domain/sources/source-schema.ts";
import type { NextCommands } from "../../domain/hints/next-commands.ts";
import type { PublicOutcome } from "./public-outcome.ts";

/**
 * One error per source skill named like a skill Tack generates, each naming the skill, its source,
 * the generated skill and the fix, and the check of each such source once, to run after the rename.
 * A command that refuses and one that reports the collisions word them the same.
 */
export const skillNameCollisionReport = (collisions: ReadonlyArray<SkillNameCollision>) => ({
  diagnostics: collisions.map((collision) => ({
    code: skillNameReservedCode,
    message: skillNameCollisionMessage(collision),
    severity: "error" as const,
    details: { subject: { ...collision } },
  })),
  next: [...new Set(collisions.map(({ sourcePath }) => sourcePath))].map(
    (sourcePath): NextCommands[number] => ["tack", "source", "check", sourcePath],
  ),
});

type SourceLabelIssue = typeof SourceLabelIssueSchema.Type;

/** The label issue that is an error: a later source declares the label an earlier one holds. */
const labelClashCode = "source-label-clash";

/** Whether a source's label issue is an error rather than a warning. */
export const isLabelClash = (issue: SourceLabelIssue) => issue.code === labelClashCode;

/** One error per source that lost its label to a source registered before it. */
const labelClashDiagnostics = (
  sources: ReadonlyArray<{
    readonly registration: SourceRegistration;
    readonly labelIssues?: ReadonlyArray<SourceLabelIssue>;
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
 * Adds to the outcome of a read-only command an error per skill named like a generated one and
 * per source that lost its label to an earlier one; the command still reports everything else. An
 * error makes a successful outcome partial, so the command exits 1.
 */
export const withSourceErrors = (
  outcome: PublicOutcome,
  catalog: {
    readonly collisions?: ReadonlyArray<SkillNameCollision> | undefined;
    readonly sources?: Parameters<typeof labelClashDiagnostics>[0] | undefined;
  },
): PublicOutcome => {
  const collisions = skillNameCollisionReport(catalog.collisions ?? []);
  const diagnostics = [...collisions.diagnostics, ...labelClashDiagnostics(catalog.sources ?? [])];
  if (diagnostics.length === 0) return outcome;
  return {
    ...outcome,
    classification: outcome.classification === "success" ? "partial" : outcome.classification,
    diagnostics: [...outcome.diagnostics, ...diagnostics],
    ...(outcome.next === undefined && collisions.next.length === 0
      ? {}
      : { next: [...(outcome.next ?? []), ...collisions.next] }),
  };
};
