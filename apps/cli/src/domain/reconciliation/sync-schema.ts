import { syncFlagFields } from "@tackup/definitions";
import { Schema } from "effect";
import { AdapterIdSchema } from "../adapters/adapter-schema.ts";
import {
  MountApplicationSchema,
  MountPlanSchema,
  OwedRemovalsSchema,
} from "../links/mount-schema.ts";
import { ReconciliationApplyResultSchema } from "./reconciliation-application-schema.ts";
import { ReconciliationCommandPlanSchema } from "./reconciliation-schema.ts";
import { SourcesSkillReportSchema } from "../generated/sources-skill-schema.ts";
import {
  SettingsFileApplicationSchema,
  SettingsFilePlanSchema,
} from "../settings-entries/plan-schema.ts";

/**
 * The flags that narrow or widen what a sync plans, as the request made them; each key is present
 * only when its flag was given. Applying a preview with the same flags writes exactly what it
 * showed. `--no-adapters` is not echoed: it is the plan's `resources` being null.
 */
const SyncOptionsSchema = Schema.Struct({
  adapters: Schema.optionalKey(Schema.Array(AdapterIdSchema)),
  ...syncFlagFields,
  /** The source `--source` named, by its label, registration ID or folder, as the request gave it. */
  source: Schema.optionalKey(Schema.String),
  /** Present when `--force` asked to write again hook entries changed outside Tack. */
  force: Schema.optionalKey(Schema.Literal(true)),
});

/** The narrowing flags a sync request carried. */
export type SyncOptions = typeof SyncOptionsSchema.Type;

/** The combined resource and docs preview returned by sync. */
export const SyncPlanSchema = Schema.Struct({
  kind: Schema.Literal("sync-plan"),
  resources: Schema.NullOr(ReconciliationCommandPlanSchema).annotate({
    description: "The harness-link plan; null when --no-adapters left it out.",
  }),
  mounts: Schema.Array(MountPlanSchema).annotate({
    description:
      "The mount plan of each owner per project, such as docs mounts; without those a flag of their owner left out.",
  }),
  /** The mounts of the synced projects whose removal is owed; absent when none is. */
  pendingRemovals: Schema.optionalKey(OwedRemovalsSchema),
  /**
   * The sources skill of each synced namespace that links a source, and whether its copy is
   * current; applying writes each one that is not, before it links it. Absent when there is none.
   */
  sourcesSkills: Schema.optionalKey(Schema.Array(SourcesSkillReportSchema)),
  /**
   * The hook entries of each harness settings file with an action or a conflict; absent when there
   * is none. Applying writes each file once and records the entries Tack owns there.
   */
  settingsEntries: Schema.optionalKey(Schema.Array(SettingsFilePlanSchema)),
  /** The narrowing flags of the request; absent when it gave none. */
  options: Schema.optionalKey(SyncOptionsSchema),
});

/** The results of applying a freshly computed combined sync plan. */
export const SyncApplicationSchema = Schema.Struct({
  kind: Schema.Literal("sync-application"),
  resources: Schema.NullOr(ReconciliationApplyResultSchema).annotate({
    description: "What applying changed among harness links; null when --no-adapters left it out.",
  }),
  mounts: Schema.Array(MountApplicationSchema),
  /** The mounts of the synced projects whose removal is still owed; absent when none is. */
  pendingRemovals: Schema.optionalKey(OwedRemovalsSchema),
  /** What applying did to each settings file that had an entry action; absent when none had. */
  settingsEntries: Schema.optionalKey(Schema.Array(SettingsFileApplicationSchema)),
});
