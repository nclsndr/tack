import type { GeneratedSkillReport } from "../generated/generated-skill-schema.ts";
import type { MountAction } from "../links/mount-schema.ts";
import type { SettingsFilePlan } from "../settings-entries/plan-schema.ts";
import type { ReconciliationUnitPlan } from "./reconciliation-schema.ts";

/** The parts of a sync plan that applying it can write; a part left out of the plan is absent. */
type SyncParts = {
  readonly units?: ReadonlyArray<Pick<ReconciliationUnitPlan, "actions">> | undefined;
  readonly mounts: ReadonlyArray<{ readonly actions: ReadonlyArray<MountAction> }>;
  readonly settingsEntries?: ReadonlyArray<Pick<SettingsFilePlan, "actions">> | undefined;
  readonly generatedSkills?: ReadonlyArray<GeneratedSkillReport> | undefined;
};

/** The number of mounts a list of actions creates or removes: a kept one or a conflict is no change. */
export const mountChanges = (actions: ReadonlyArray<MountAction>) =>
  actions.filter(({ action }) => action === "create" || action === "remove").length;

/** The generated skills a sync writes: each that is stale or missing. */
export const skillsToWrite = (reports: ReadonlyArray<GeneratedSkillReport>) =>
  reports.filter((report) => report.state !== "current");

/**
 * The changes applying a sync plan makes: `links` counts every link action, and `others` the mounts
 * it creates or removes, the hook entries it changes and the generated skills it writes. A removal
 * still owed is none of them, as a sync never settles one. Every preview that says whether a sync
 * has something to apply reads this count.
 */
export const syncChanges = ({ units, mounts, settingsEntries, generatedSkills }: SyncParts) => ({
  links: (units ?? []).reduce((total, unit) => total + unit.actions.length, 0),
  others:
    mountChanges(mounts.flatMap(({ actions }) => actions)) +
    (settingsEntries ?? []).reduce((total, file) => total + file.actions.length, 0) +
    skillsToWrite(generatedSkills ?? []).length,
});
