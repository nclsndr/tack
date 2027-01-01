import { Schema } from "effect";
import {
  MountOutcomeSchema,
  OwedRemovalsSchema,
  MountRemovalActionsSchema,
} from "../links/mount-schema.ts";
import { AdapterIdSchema } from "../adapters/adapter-schema.ts";
import {
  ManagedLinkEvidenceSchema,
  ManagedLinkEvidenceCollectionSchema,
  ManagedLinkTargetSchema,
  managedLinkDestinationIdentity,
  managedLinkTargetIdentity,
} from "../links/managed-link-schema.ts";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import {
  PendingRemovalCauseSchema,
  ReportedPendingRemovalCollectionSchema,
  type PendingRemovalCause,
} from "../links/pending-removal-schema.ts";
import { managedLinkDestinationPath } from "../adapters/adapter-layout.ts";
import { ProjectNameSchema, ReportedProjectRecordSchema } from "../projects/project-schema.ts";
import { SourceRegistrationIdSchema } from "@tackup/definitions";
import { DestinationObservationSchema } from "./destination-observation-schema.ts";
import {
  SettingsFileApplicationSchema,
  SettingsFilePlanSchema,
} from "../settings-entries/plan-schema.ts";
import { isSortedUnique, sortedUnique } from "../identity/ordering.ts";
import {
  BundleRevisionOutcomesSchema,
  BundleRevisionPlanSchema,
} from "../state/bundle-revision-schema.ts";

const SelectedRemovalTargetsSchema = Schema.Array(ManagedLinkTargetSchema).check(
  sortedUnique((target) => managedLinkTargetIdentity(target), {
    duplicate: "Selected removal targets must be unique.",
    unordered: "Selected removal targets must use canonical code-unit ordering.",
  }),
);

/**
 * What a removal did with one reader cache. One `in-use` belongs to a reader that still runs, whose
 * session removes it when it stops.
 */
const ReaderCacheOutcomeSchema = Schema.Union([
  Schema.TaggedStruct("removed", { path: CanonicalPathSchema }),
  Schema.TaggedStruct("in-use", { path: CanonicalPathSchema }),
]);

/** The reader caches a plan deletes; absent when there is none. */
export const ReaderCachesPlanSchema = Schema.optionalKey(Schema.Array(CanonicalPathSchema));

/** What became of the reader caches of a plan; absent when there was none. */
export const ReaderCachesResultSchema = Schema.optionalKey(Schema.Array(ReaderCacheOutcomeSchema));

/** The maintenance boundary addressed by one removal plan. */
export const RemovalScopeSchema = Schema.Union([
  Schema.TaggedStruct("project-root", {
    canonicalRoot: CanonicalPathSchema,
    projectName: ProjectNameSchema,
  }),
  Schema.TaggedStruct("project", { projectName: ProjectNameSchema }),
  Schema.TaggedStruct("selected-targets", { targets: SelectedRemovalTargetsSchema }),
  Schema.TaggedStruct("retry-targets", { targets: SelectedRemovalTargetsSchema }),
  Schema.TaggedStruct("adapter", { adapter: AdapterIdSchema }),
  /**
   * Every link and mount that delivers a resource of one source, wherever it is, and every link of
   * a skill Tack generated from it alone, named in `generatedSkills`: its guidance skill under each
   * name its records hold that no other source holds now.
   */
  Schema.TaggedStruct("source", {
    sourceRegistrationId: SourceRegistrationIdSchema,
    generatedSkills: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  Schema.TaggedStruct("maintenance", {}),
  Schema.TaggedStruct("reset", {}),
]);

/** One planned cleanup operation, before filesystem mutation. */
const RemovalActionSchema = Schema.Union([
  Schema.TaggedStruct("retire", {
    destinationPath: CanonicalPathSchema,
    evidence: ManagedLinkEvidenceSchema,
  }),
  Schema.TaggedStruct("remove", {
    /**
     * Other adapters whose directories resolve through an operator's alias to the physical
     * directory of this link. Removing the link with Tack's authority also removes it for them.
     */
    alsoReachedBy: Schema.optionalKey(Schema.NonEmptyArray(AdapterIdSchema)),
    destinationPath: CanonicalPathSchema,
    evidence: ManagedLinkEvidenceSchema,
  }),
  Schema.TaggedStruct("blocked", {
    destinationPath: CanonicalPathSchema,
    evidence: ManagedLinkEvidenceSchema,
    message: Schema.String,
    observation: DestinationObservationSchema,
  }),
]);

const actionEvidenceDestinationMatches = (action: typeof RemovalActionSchema.Type) =>
  action.destinationPath === managedLinkDestinationPath(action.evidence) &&
  (action._tag !== "blocked" || action.observation.destinationPath === action.destinationPath);

/** A deterministic, JSON-safe removal-only plan. */
const RemovalPlanFieldsSchema = Schema.Struct({
  actions: Schema.Array(RemovalActionSchema).check(
    Schema.makeFilter((actions) => [
      ...(isSortedUnique(actions.map((action) => action.destinationPath))
        ? []
        : ["Removal actions must use unique code-unit ordered destinations."]),
      ...(actions.every(actionEvidenceDestinationMatches)
        ? []
        : ["Removal actions must derive destinations from their evidence."]),
    ]),
  ),
  cause: PendingRemovalCauseSchema,
  expectedManagedLinks: ManagedLinkEvidenceCollectionSchema.check(
    // Planning sorts evidence by this destination identity, which orders resource kind before name.
    sortedUnique(
      managedLinkDestinationIdentity,
      "Removal evidence must use deterministic ordering.",
    ),
  ),
  /** The mounts the plan removes, each with its owner, observed as a removal or as the conflict apply refuses. */
  mountActions: Schema.optionalKey(MountRemovalActionsSchema),
  /**
   * The settings files the plan takes Tack's recorded hook entries out of, each planned as a sync
   * plans hooks no longer selected; absent when the scope holds none.
   */
  settingsEntries: Schema.optionalKey(Schema.Array(SettingsFilePlanSchema)),
  /**
   * What the removal does with the bundle revisions; absent when it has nothing to say of one, and
   * from a removal that leaves them all.
   */
  bundleRevisions: Schema.optionalKey(BundleRevisionPlanSchema),
  /**
   * Present when the state document goes too once every link the plan names is gone, one that is
   * blocked now included: from a reset, and from the retry of one that did not finish. Absent when
   * hook entries stay, as in a settings file Tack cannot read, since the state keeps their records.
   */
  deletesState: Schema.optionalKey(Schema.Literal(true)),
  /** The reader caches that go with the projects the removal forgets, or with the state. */
  readerCaches: ReaderCachesPlanSchema,
  expectedPendingRemovals: ReportedPendingRemovalCollectionSchema,
  expectedProject: Schema.optionalKey(ReportedProjectRecordSchema),
  expectedProjects: Schema.optionalKey(
    Schema.Array(ReportedProjectRecordSchema).check(
      sortedUnique((project) => project.name, "Removal projects must use deterministic ordering."),
    ),
  ),
  finalizeProject: Schema.Boolean,
  kind: Schema.Literal("managed-removal-plan"),
  scope: RemovalScopeSchema,
  version: Schema.Literal(1),
});

/** A deterministic, JSON-safe removal-only plan. */
export const RemovalPlanSchema = RemovalPlanFieldsSchema.check(
  Schema.makeFilter((plan) => [
    ...(plan.scope._tag === "reset" && (plan.cause !== "reset" || plan.finalizeProject !== false)
      ? ["Reset removal plans must use the reset cause and cannot finalize projects."]
      : []),
    ...(plan.scope._tag === "retry-targets" &&
    (plan.cause !== "clean" || plan.finalizeProject !== false)
      ? ["Retry removal plans must use the clean fallback cause and scoped finalization."]
      : []),
  ]),
);

/** One applied, safely skipped, or failed cleanup operation. */
const RemovalActionOutcomeSchema = Schema.Union([
  Schema.TaggedStruct("applied", {
    action: Schema.Union([
      Schema.TaggedStruct("retire", {
        destinationPath: CanonicalPathSchema,
        evidence: ManagedLinkEvidenceSchema,
      }),
      Schema.TaggedStruct("remove", {
        destinationPath: CanonicalPathSchema,
        evidence: ManagedLinkEvidenceSchema,
      }),
    ]),
  }),
  Schema.TaggedStruct("skipped", {
    action: RemovalActionSchema,
    reason: Schema.String,
  }),
  Schema.TaggedStruct("failed", {
    action: RemovalActionSchema,
    code: Schema.Literal("filesystem-failure"),
    message: Schema.String,
  }),
]);

/** A durable result from one independent removal run. */
export const RemovalResultSchema = Schema.Struct({
  actions: Schema.Array(RemovalActionOutcomeSchema),
  mountActions: Schema.optionalKey(Schema.Array(MountOutcomeSchema)),
  /** What applying did to each settings file with an entry to take out or a record to forget. */
  settingsEntries: Schema.optionalKey(Schema.Array(SettingsFileApplicationSchema)),
  /** What became of each bundle revision the plan removes. */
  bundleRevisions: Schema.optionalKey(BundleRevisionOutcomesSchema),
  /** What became of each reader cache of a project the removal forgot, or of the state it deleted. */
  readerCaches: ReaderCachesResultSchema,
  finalizedProject: Schema.Boolean,
  /** Present when nothing was left to keep, so the state document went too. */
  stateDeleted: Schema.optionalKey(Schema.Literal(true)),
  kind: Schema.Literal("managed-removal-application"),
  /** The removals still owed, harness links and mounts alike. */
  pendingRemovals: OwedRemovalsSchema,
  version: Schema.Literal(1),
});

/** The schema for one cleanup scope. */
export type RemovalScope = typeof RemovalScopeSchema.Type;

/** The schema for one planned cleanup action. */
export type RemovalAction = typeof RemovalActionSchema.Type;

/** The schema for one cleanup plan. */
export type RemovalPlan = typeof RemovalPlanSchema.Type;

/** The schema for one cleanup outcome. */
export type RemovalActionOutcome = typeof RemovalActionOutcomeSchema.Type;

/** What a removal did with one reader cache. */
export type ReaderCacheOutcome = typeof ReaderCacheOutcomeSchema.Type;

/** The schema for one cleanup result. */
export type RemovalResult = typeof RemovalResultSchema.Type;

/** One explicit removal lifecycle request; the cause defaults from the scope. */
export type RemovalRequest = {
  readonly cause?: PendingRemovalCause;
  readonly scope: RemovalScope;
};

/** Reports an explicit removal request for an unknown project namespace. */
export class RemovalProjectNotFoundError extends Schema.TaggedError<RemovalProjectNotFoundError>()(
  "RemovalProjectNotFoundError",
  { projectName: Schema.String },
) {}

/** Reports an explicit removal request for a root not retained by its project. */
export class RemovalRootNotFoundError extends Schema.TaggedError<RemovalRootNotFoundError>()(
  "RemovalRootNotFoundError",
  { canonicalRoot: Schema.String, projectName: Schema.String },
) {}
