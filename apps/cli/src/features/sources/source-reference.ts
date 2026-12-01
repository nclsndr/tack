import { Effect, Schema } from "effect";
import { compareCodeUnits } from "../../domain/identity/ordering.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { SourceRegistrationIdSchema } from "../../domain/sources/source-schema.ts";

/** Reports a source label or registration ID that names no single registered source. */
export class SourceReferenceError extends Schema.TaggedError<SourceReferenceError>()(
  "SourceReferenceError",
  {
    code: Schema.Literals(["source-not-found", "source-label-ambiguous"]),
    message: Schema.String,
    /** The registration IDs an ambiguous label names, for the operator to choose from. */
    candidates: Schema.Array(Schema.String),
  },
) {}

const isRegistrationId = Schema.is(SourceRegistrationIdSchema);

/**
 * Resolves a source label or registration ID to exactly one inspected source. A source that is gone
 * has no label, so only its registration ID names it.
 */
export const resolveSourceReference = (
  inspections: ReadonlyArray<DeclaredSourceInspection>,
  reference: string,
): Effect.Effect<DeclaredSourceInspection, SourceReferenceError> => {
  const matches = inspections.filter((inspection) =>
    isRegistrationId(reference)
      ? inspection.registration.id === reference
      : inspection.label === reference,
  );
  const [only] = matches;
  if (matches.length > 1)
    return Effect.fail(
      new SourceReferenceError({
        code: "source-label-ambiguous",
        message: `Source label ${reference} belongs to several registrations. Use one registration ID.`,
        candidates: matches.map((inspection) => inspection.registration.id).sort(compareCodeUnits),
      }),
    );
  if (only === undefined)
    return Effect.fail(
      new SourceReferenceError({
        code: "source-not-found",
        message: `No registered source has the label or registration ID ${reference}. A source that is gone has no label: use its registration ID from \`tack source\`.`,
        candidates: [],
      }),
    );
  return Effect.succeed(only);
};
