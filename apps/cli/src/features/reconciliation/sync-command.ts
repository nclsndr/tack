import { ownersLeftOut, type SyncFlags } from "@tackup/definitions";
import { Effect } from "effect";
import {
  mountPendingRemovalsOf,
  ownerOf,
  type MountApplication,
  type MountPlan,
  type MountPendingRemoval,
} from "../../domain/links/mount-schema.ts";
import { filledSlots } from "../slots/extension-slots.ts";
import { applyMountActions, mountPreparedBatchOf } from "../links/mount-links.ts";
import { previewOrApply } from "../writer/recovered-writer.ts";
import type { StateCheckpointWriter, StateOptions } from "../../services/state-store.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";
import {
  applyReconciliationUnits,
  preparedBatchOfPlan,
  reconciliationResultOf,
} from "./reconciliation-application.ts";
import { runPreparedBatch } from "../links/link-engine.ts";
import type { GeneratedSkillReport } from "../../domain/generated/generated-skill-schema.ts";
import {
  observeGeneratedSkill,
  pruneGeneratedSkills,
  recordGuidanceOwners,
  writeGeneratedSkills,
} from "./generated-skills.ts";
import type { ReconciliationApplyResult } from "../../domain/reconciliation/reconciliation-application-schema.ts";
import {
  prepareReconciliation,
  type PreparedReconciliation,
  type ReconcileCommandOptions,
} from "./reconcile-command.ts";
import type { PartialCause } from "./partial-cause.ts";
import { planRequestedMounts } from "../links/mount-requests.ts";
import type {
  SettingsFileApplication,
  SettingsFilePlan,
} from "../../domain/settings-entries/plan-schema.ts";
import {
  applyHookEntries,
  planHookEntries,
  withHookEntryRecords,
} from "../settings-entries/hook-entries.ts";
import {
  applyLinkChanges,
  harnessLink,
  type LinkChange,
} from "../../domain/links/link-record-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { settlementChange } from "../links/link-settlement.ts";

/** The resource and docs plans one sync computes from a single state snapshot. */
export type SyncPlan = {
  readonly resources?: PreparedReconciliation;
  /** The enabled profiles that do not fully resolve, when only mounts are planned. */
  readonly layerCauses?: ReadonlyArray<PartialCause>;
  /** Each planned guidance skill and whether its copy is current; none when no links are planned. */
  readonly generatedSkills: ReadonlyArray<GeneratedSkillReport>;
  /** The mount plan of each owner per synced project. */
  readonly mounts: ReadonlyArray<MountPlan>;
  /** The mounts of the synced projects whose removal is owed when the plan was made. */
  readonly pendingRemovals: ReadonlyArray<MountPendingRemoval>;
  /** The hook entries of each harness settings file with something to do or a conflict. */
  readonly settingsEntries: ReadonlyArray<SettingsFilePlan>;
};

/** What applying a sync plan did to harness links and to each project's docs mounts. */
export type SyncApplication = {
  readonly resources: ReconciliationApplyResult | undefined;
  readonly mounts: ReadonlyArray<MountApplication>;
  /** What applying did to each settings file that had an entry action. */
  readonly settingsEntries: ReadonlyArray<SettingsFileApplication>;
  /** The mounts whose removal is still owed; a sync reports what its plan found. */
  readonly pendingRemovals: ReadonlyArray<MountPendingRemoval>;
};

/**
 * The owed mount removals of the projects a sync covers, and of its one source when it names one,
 * for the owners whose mounts it plans.
 */
const mountsPendingOf = (
  links: Parameters<typeof mountPendingRemovalsOf>[0],
  { projectNames, sourceRegistrationId }: PreparedReconciliation,
  owners: ReadonlyArray<string>,
) =>
  mountPendingRemovalsOf(links).filter(
    (pending) =>
      owners.includes(ownerOf(pending.evidence)) &&
      projectNames.includes(pending.evidence.projectName) &&
      (sourceRegistrationId === undefined ||
        pending.evidence.resource.sourceRegistrationId === sourceRegistrationId),
  );

/** Plans selected resources and attached docs against the supplied state without writing. */
export const planSync = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  options: ReconcileCommandOptions & SyncFlags,
  snapshot: CommandSnapshot,
) {
  const prepared = yield* prepareReconciliation(stateOptions, options, snapshot);
  const leftOut = ownersLeftOut(options);
  const planners = yield* filledSlots(
    snapshot.state.data.enabledExtensions?.filter((id) => leftOut.includes(id) === false),
    "mountRequests",
  );
  const mounts =
    planners.length === 0
      ? []
      : yield* Effect.forEach(
          prepared.projectNames.filter(
            (projectName) =>
              prepared.causes.some(
                (cause) =>
                  cause.code === "profile-inventory-unresolved" &&
                  cause.subject.namespace["_tag"] === "project" &&
                  cause.subject.namespace.projectName === projectName,
              ) === false,
          ),
          (projectName) =>
            Effect.flatMap(
              Effect.all([snapshot.catalog, snapshot.profileLayers]),
              ([catalog, layers]) =>
                Effect.forEach(planners, ({ owner, fill }) =>
                  planRequestedMounts(
                    snapshot.state,
                    catalog,
                    layers,
                    {
                      projectName,
                      ...(prepared.sourceRegistrationId === undefined
                        ? {}
                        : { sourceRegistrationId: prepared.sourceRegistrationId }),
                    },
                    owner,
                    fill,
                  ),
                ),
            ),
        ).pipe(Effect.map((plans) => plans.flat()));
  const linksPlanned = options.adapterOverride?.length !== 0;
  return {
    ...(linksPlanned ? { resources: prepared } : {}),
    ...(linksPlanned
      ? {}
      : {
          layerCauses: prepared.causes.filter(({ code }) => code === "profile-layer-unresolved"),
        }),
    generatedSkills: linksPlanned
      ? yield* Effect.forEach(prepared.generatedSkills.skills, observeGeneratedSkill)
      : [],
    mounts,
    pendingRemovals: mountsPendingOf(
      snapshot.state.data.links,
      prepared,
      planners.map(({ owner }) => owner),
    ),
    settingsEntries: linksPlanned
      ? yield* planHookEntries(snapshot.state, yield* snapshot.catalog, prepared.plan, {
          force: options.force === true,
          home: stateOptions.homeDirectory,
          layers: yield* snapshot.profileLayers,
          ...(prepared.sourceRegistrationId === undefined
            ? {}
            : { sourceRegistrationId: prepared.sourceRegistrationId }),
        })
      : [],
  } satisfies SyncPlan;
});

/** Plans selected resources and attached docs from one snapshot, then applies under one writer. */
export const runSyncCommand = Effect.fn("reconciliation.runSyncCommand")(function* (
  stateOptions: StateOptions,
  options: ReconcileCommandOptions & SyncFlags,
) {
  return yield* previewOrApply(stateOptions, {
    apply: options.apply,
    plan: (snapshot) => planSync(stateOptions, options, snapshot),
    // Harness links first, then docs, as one prepared batch: one write to prepare it and one to settle it.
    applyPlan: applySyncPlan,
  });
});

/**
 * Applies a sync plan: writes the guidance skills first, so a link created next never points at
 * nothing, then links through the shared prepared-batch writer, then writes hook entries into
 * harness settings files, then records the source of each guidance skill it planned, then removes
 * the folders of the guidance skills no link points at any more: a folder it cannot remove leaves
 * every link, hook entry and record written.
 */
export const applySyncPlan = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  plan: SyncPlan,
) {
  const generated = plan.resources?.generatedSkills;
  if (generated !== undefined) yield* writeGeneratedSkills(generated, plan.generatedSkills);
  const linked = yield* applyLinks(writer, plan);
  const settingsEntries = yield* applyHookEntries(writer, plan.settingsEntries);
  if (generated !== undefined) {
    yield* recordGuidanceOwners(writer, generated);
    yield* pruneGeneratedSkills(generated, writer.current().data.links);
  }
  return { ...linked, settingsEntries } satisfies SyncApplication;
});

/** The journal entries of a sync plan: one for every link and mount it creates, replaces or removes. */
const linkBatchOf = (plan: SyncPlan) => [
  ...(plan.resources === undefined ? [] : preparedBatchOfPlan(plan.resources.plan)),
  ...mountPreparedBatchOf(plan.mounts),
];

/**
 * The state without the records a sync plan ends: the links and mounts it removes, replaces or
 * forgets, and the hook entries it takes out, as they are once every action succeeds. The links it
 * makes are not added.
 */
export const withoutSyncedRecords = (state: State, plan: SyncPlan): State => {
  const forgotten = (plan.resources?.plan.units ?? []).flatMap((unit) =>
    unit.actions.flatMap((action): ReadonlyArray<LinkChange> =>
      action._tag === "evidence-retire"
        ? [{ _tag: "unmanage", link: harnessLink(action.evidence) }]
        : [],
    ),
  );
  const ended = linkBatchOf(plan).flatMap((entry) => {
    const change = settlementChange(entry, entry._tag === "create" ? "keep" : "retire");
    return change === undefined ? [] : [change];
  });
  return withHookEntryRecords(
    {
      ...state,
      data: {
        ...state.data,
        links: applyLinkChanges(state.data.links, [...forgotten, ...ended]),
      },
    },
    plan.settingsEntries,
  );
};

/** Links and mounts what a sync plan holds, through the shared prepared-batch writer. */
const applyLinks = (writer: StateCheckpointWriter, plan: SyncPlan) =>
  runPreparedBatch(writer, linkBatchOf(plan), (ledger) =>
    Effect.gen(function* () {
      const resources =
        plan.resources === undefined
          ? undefined
          : reconciliationResultOf(
              plan.resources.plan,
              yield* applyReconciliationUnits(ledger, plan.resources.plan),
            );
      const mounts: MountApplication[] = [];
      for (const entry of plan.mounts) mounts.push(yield* applyMountActions(ledger, entry));
      // A sync never owes or settles a removal, so what it reports is what the plan found.
      return { resources, mounts, pendingRemovals: plan.pendingRemovals };
    }),
  );
