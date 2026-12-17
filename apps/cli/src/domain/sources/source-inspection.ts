import type { LabelledSource } from "@tackup/definitions";
import { Schema } from "effect";
import {
  SourceIssueSchema,
  SourceLabelIssueSchema,
  SourceRegistrationSchema,
  SourceGuidanceSchema,
  SourceWarningSchema,
  type SourceDeclaration,
  type SourceRegistration,
} from "./source-schema.ts";

/** Plain diagnostic data exposed by source inspection and catalog consumers. */
export type SourceIssue = typeof SourceIssueSchema.Type;

/** Where a source comes from when the operator did not register it: the release or a bundle. */
export const sourceOrigin = { origin: Schema.optionalKey(Schema.Literals(["builtin", "bundle"])) };

/**
 * The label, description, guidance, maintainers and dependencies of one registered source, as
 * `source` reports them.
 */
export const sourceLabelFacts = {
  label: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  guidance: Schema.optionalKey(SourceGuidanceSchema),
  labelOrigin: Schema.optionalKey(Schema.Literals(["declared", "derived", "clashing"])),
  maintainers: Schema.optionalKey(Schema.Array(Schema.String)),
  dependsOn: Schema.optionalKey(Schema.Array(Schema.String)),
  labelIssues: Schema.optionalKey(Schema.Array(SourceLabelIssueSchema)),
  warnings: Schema.optionalKey(Schema.Array(SourceWarningSchema)),
};

/** A registered source whose declaration validated. */
export const HealthySourceInspectionSchema = Schema.Struct({
  ...sourceOrigin,
  ...sourceLabelFacts,
  registration: SourceRegistrationSchema,
  status: Schema.Literal("healthy"),
});

/** A registered source that could not be read or validated, with the issue that stopped it. */
export const UnhealthySourceInspectionSchema = Schema.Struct({
  ...sourceOrigin,
  ...sourceLabelFacts,
  issue: SourceIssueSchema,
  registration: SourceRegistrationSchema,
  status: Schema.Literal("unhealthy"),
});

/** The label, maintainers and dependencies of one registered source, as `source` reports them. */
type SourceLabelFacts = Omit<
  typeof HealthySourceInspectionSchema.Type,
  "origin" | "registration" | "status"
>;

/** The public health of one registered source. */
export type SourceInspection =
  | typeof HealthySourceInspectionSchema.Type
  | typeof UnhealthySourceInspectionSchema.Type;

/**
 * One source inspection that also retains the declaration a healthy source was validated with,
 * so catalog discovery consumes that exact declaration instead of reading `tack.yaml` again.
 */
export type DeclaredSourceInspection = {
  readonly origin?: "builtin" | "bundle";
  /** Present on a bundle-provided source that nothing in Tack's state uses: it holds no name. */
  readonly unusedBundle?: true;
} & SourceLabelFacts &
  (
    | {
        readonly declaration: SourceDeclaration;
        readonly registration: SourceRegistration;
        readonly status: "healthy";
      }
    | {
        readonly issue: SourceIssue;
        readonly registration: SourceRegistration;
        readonly status: "unhealthy";
      }
  );

/** A heads-up about a healthy source. */
export type SourceWarning = typeof SourceWarningSchema.Type;

/** Whether a source warns that it declares no resources, so nothing from it is cataloged. */
export const declaresNothing = (source: {
  readonly status: "healthy" | "unhealthy";
  readonly warnings?: ReadonlyArray<SourceWarning>;
}) => (source.warnings ?? []).some(({ code }) => code === "source-declares-no-resources");

/** The label that names one source alone: none when it has no label or shares it with another. */
export const usableLabelOf = (source: {
  readonly label?: string;
  readonly labelOrigin?: string;
}) => (source.labelOrigin === "clashing" ? undefined : source.label);

/**
 * The shortest exact target that names a registered source in a command line: its label, or the
 * path of its folder when it has no usable label, as for a clash or a source Tack cannot read.
 */
export const sourceTargetOf = (source: {
  readonly label?: string;
  readonly labelOrigin?: "declared" | "derived" | "clashing";
  readonly registration: { readonly canonicalPath: string };
}) => usableLabelOf(source) ?? source.registration.canonicalPath;

/** The label of each source that has one, by its registration ID, as docs mount paths read it. */
export const sourceLabelsOf = (
  sources: ReadonlyArray<{
    readonly label?: string;
    readonly registration: { readonly id: string };
  }>,
): ReadonlyArray<LabelledSource> =>
  sources.flatMap((source) =>
    source.label === undefined
      ? []
      : [{ label: source.label, sourceRegistrationId: source.registration.id }],
  );
