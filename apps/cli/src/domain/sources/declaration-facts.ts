import { Schema } from "effect";
import { compareCodeUnits } from "@tackup/definitions";
import { ResourceKindSchema, type ResourceKind } from "../resources/kinds.ts";

/** One problem found under a declaration, with the candidate it concerns when it has one. */
const DeclarationProblemSchema = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  candidatePath: Schema.optionalKey(Schema.String),
});
type DeclarationProblem = typeof DeclarationProblemSchema.Type;

/**
 * What one declaration of a source's `tack.yaml` contributes: its kind, declared path, patterns,
 * the number of resources the catalog holds because of it, and every problem found under it.
 * Facts follow the order of the file, so an entry that did not decode still has a row.
 */
export const DeclarationFactsSchema = Schema.Struct({
  kind: ResourceKindSchema,
  /** The declared path, absent when the entry has none. */
  path: Schema.optionalKey(Schema.String),
  /** The declared name of a scripts or docs entry. */
  name: Schema.optionalKey(Schema.String),
  include: Schema.optionalKey(Schema.Array(Schema.String)),
  exclude: Schema.optionalKey(Schema.Array(Schema.String)),
  resources: Schema.Number,
  problems: Schema.Array(DeclarationProblemSchema),
});
export type DeclarationFacts = typeof DeclarationFactsSchema.Type;

/**
 * A source's resources in the order of its `tack.yaml`: by the place of the declaration that found
 * each one, its `declaredPath`, among the source's `declarations`, and by name among those one
 * declaration found. A declaration that names one resource keeps that resource at its place; the
 * resources of a declared folder sort by name there. A resource no declaration of `declarations`
 * found follows them all, by name.
 */
export const inDeclarationOrder = <
  Entry extends {
    readonly address: { readonly kind: ResourceKind; readonly name: string };
    readonly declaredPath?: string;
  },
>(
  entries: ReadonlyArray<Entry>,
  declarations: ReadonlyArray<DeclarationFacts>,
): ReadonlyArray<Entry> => {
  // A declaration that found no resource, such as an entry that did not decode, holds no place.
  const placeOf = (entry: Entry) => {
    const index = declarations.findIndex(
      (declaration) =>
        declaration.kind === entry.address.kind &&
        declaration.path === entry.declaredPath &&
        declaration.resources > 0,
    );
    return index === -1 ? declarations.length : index;
  };
  return entries.toSorted(
    (left, right) =>
      placeOf(left) - placeOf(right) ||
      compareCodeUnits(left.address.name, right.address.name) ||
      compareCodeUnits(left.address.kind, right.address.kind),
  );
};

/** A declaration while discovery runs: problems are added as candidates are found and parsed. */
export type DeclarationRecord = Omit<DeclarationFacts, "resources" | "problems"> & {
  readonly problems: Array<DeclarationProblem>;
};

/** Starts the record of one declaration entry, with no problem yet. */
export const declarationRecord = (
  kind: ResourceKind,
  facts: Omit<DeclarationFacts, "kind" | "resources" | "problems">,
): DeclarationRecord => ({ kind, ...facts, problems: [] });

/** Closes a record into facts once the catalog knows how many resources it contributed. */
export const declarationFacts = (
  record: DeclarationRecord,
  resources: number,
): DeclarationFacts => ({ ...record, resources });

/**
 * Whether a source's declarations load nothing because each one has a problem: every declaration
 * contributes no resource and reports at least one problem. A source that declares nothing does
 * not count: `source-declares-no-resources` already warns about it.
 */
export const loadsNothing = (
  declarations: ReadonlyArray<{
    readonly resources: number;
    readonly problems: ReadonlyArray<unknown>;
  }>,
) =>
  declarations.length > 0 &&
  declarations.every(
    (declaration) => declaration.resources === 0 && declaration.problems.length > 0,
  );
