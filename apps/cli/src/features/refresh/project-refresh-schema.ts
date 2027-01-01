import { Schema } from "effect";
import { HandMadeEntrySchema } from "../../domain/adapters/hand-made-entry.ts";
import { ManagedLinkEvidenceCollectionSchema } from "../../domain/links/managed-link-schema.ts";
import { MountApplicationSchema, MountPlanSchema } from "../../domain/links/mount-schema.ts";
import {
  ReaderCachesPlanSchema,
  ReaderCachesResultSchema,
  RemovalPlanSchema,
  RemovalResultSchema,
} from "../../domain/reconciliation/removal-schema.ts";
import {
  ProjectNameSchema,
  ProjectPathSchema,
  ReportedProjectRecordSchema,
} from "../../domain/projects/project-schema.ts";

/** The only project-refresh plan version supported by this release. */
export const projectRefreshPlanVersion = 1 as const;

/** The project registrations addressed by one refresh plan. */
const ProjectRefreshScopeSchema = Schema.Union([
  Schema.TaggedStruct("all", {}),
  Schema.TaggedStruct("project", { projectName: ProjectNameSchema }),
]);

/** Requested refresh selector and the evidence used for a bare request. */
export const ProjectRefreshSelectionSchema = Schema.Struct({
  cwd: Schema.optionalKey(ProjectPathSchema),
  selector: Schema.Union([
    Schema.TaggedStruct("bare", {}),
    Schema.TaggedStruct("all", {}),
    Schema.TaggedStruct("project", { projectName: ProjectNameSchema }),
  ]),
  projectName: Schema.optionalKey(ProjectNameSchema),
  matchedBy: Schema.optionalKey(
    Schema.Union([
      Schema.TaggedStruct("git-directory", { gitCommonDirectory: ProjectPathSchema }),
      Schema.TaggedStruct("containing-root", { root: ProjectPathSchema }),
    ]),
  ),
});

/** A stale root and the safe lifecycle handoff selected by the planner. */
const ProjectRefreshRemovalSchema = Schema.Struct({
  action: Schema.Literals(["deregister", "handoff"]),
  canonicalRoot: ProjectPathSchema,
  finalProject: Schema.Boolean,
  hasManagedEvidence: Schema.Boolean,
  rootReachable: Schema.Boolean,
});

/** The expected project snapshot and deterministic root changes for one refresh. */
const ProjectRefreshProjectSchema = Schema.Struct({
  additions: Schema.Array(ProjectPathSchema),
  expectedManagedLinks: ManagedLinkEvidenceCollectionSchema,
  expectedProject: ReportedProjectRecordSchema,
  observedRoots: Schema.Array(ProjectPathSchema),
  reactivations: Schema.Array(ProjectPathSchema),
  removals: Schema.Array(ProjectRefreshRemovalSchema),
});

/** A deterministic, read-only refresh plan for registered project worktrees. */
const ProjectRefreshPlanSchema = Schema.Struct({
  kind: Schema.Literal("project-refresh-plan"),
  projects: Schema.Array(ProjectRefreshProjectSchema),
  scope: ProjectRefreshScopeSchema,
  version: Schema.Literal(projectRefreshPlanVersion),
});

/** A root transition reported by refresh application. */
const ProjectRefreshChangeSchema = Schema.Struct({
  action: Schema.Literals(["added", "deregistered", "handoff", "reactivated"]),
  canonicalRoot: ProjectPathSchema,
  projectName: ProjectNameSchema,
});

/** A deterministic outcome from applying one refresh plan. */
const ProjectRefreshResultSchema = Schema.Struct({
  changes: Schema.Array(ProjectRefreshChangeSchema),
  removedProjects: Schema.Array(ProjectNameSchema),
  version: Schema.Literal(projectRefreshPlanVersion),
});

export type ProjectRefreshRemoval = typeof ProjectRefreshRemovalSchema.Type;
export type ProjectRefreshScope = typeof ProjectRefreshScopeSchema.Type;
export type ProjectRefreshProject = typeof ProjectRefreshProjectSchema.Type;
export type ProjectRefreshPlan = typeof ProjectRefreshPlanSchema.Type;
export type ProjectRefreshChange = typeof ProjectRefreshChangeSchema.Type;
export type ProjectRefreshResult = typeof ProjectRefreshResultSchema.Type;

/** The only composite project-refresh command format supported by this release. */
export const projectRefreshCommandVersion = 1 as const;

/** A Git refresh paired with the exact cleanup work its handoffs require. */
export const ProjectRefreshCommandPlanSchema = Schema.Struct({
  /** The mount plan of each owner for the refreshed project, such as its docs mounts. */
  mounts: Schema.Array(MountPlanSchema),
  handMade: Schema.Array(HandMadeEntrySchema).annotate({
    description:
      "Entries in the folders for skills and agents of the enabled adapters, in the roots this refresh adds or reactivates, that Tack has no record of. Refresh leaves them untouched.",
  }),
  kind: Schema.Literal("project-refresh-command-plan"),
  /** The reader caches of each project the root changes alone forget; a cleanup names its own. */
  readerCaches: ReaderCachesPlanSchema,
  refresh: ProjectRefreshPlanSchema,
  removals: Schema.Array(RemovalPlanSchema),
  selection: ProjectRefreshSelectionSchema,
  version: Schema.Literal(projectRefreshCommandVersion),
});

/** The state and filesystem outcomes from applying one composite refresh plan. */
export const ProjectRefreshCommandResultSchema = Schema.Struct({
  mounts: Schema.Array(MountApplicationSchema),
  kind: Schema.Literal("project-refresh-command-application"),
  readerCaches: ReaderCachesResultSchema,
  refresh: ProjectRefreshResultSchema,
  removals: Schema.Array(RemovalResultSchema),
  version: Schema.Literal(projectRefreshCommandVersion),
});

export type ProjectRefreshCommandPlan = typeof ProjectRefreshCommandPlanSchema.Type;
export type ProjectRefreshCommandResult = typeof ProjectRefreshCommandResultSchema.Type;
