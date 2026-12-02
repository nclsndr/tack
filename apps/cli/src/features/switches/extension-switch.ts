import { builtinSourceIdOf, type ExtensionId } from "@tackup/definitions";
import { Effect, Predicate } from "effect";
import { compareCodeUnits } from "../../domain/identity/ordering.ts";
import { managedMountsOf, ownerOf } from "../../domain/links/mount-schema.ts";
import type { ReconciliationActionOutcome } from "../../domain/reconciliation/reconciliation-application-schema.ts";
import type {
  ReconciliationAction,
  ReconciliationConflict,
  ReconciliationPlan,
} from "../../domain/reconciliation/reconciliation-schema.ts";
import type { Selector } from "../../domain/projects/project-schema.ts";
import type { LinkableAddress } from "../../domain/sources/catalog-schema.ts";
import type { StateCheckpointWriter, StateOptions } from "../../services/state-store.ts";
import type { ExtensionSlots } from "../extensions/slot-contract.ts";
import {
  enabledExtensionsOf,
  requireInstallable,
  switchedState,
  type ExtensionChange,
} from "../extensions/extensions.ts";
import { runPreparedBatch } from "../links/link-engine.ts";
import {
  applyReconciliationUnits,
  preparedBatchOfPlan,
} from "../reconciliation/reconciliation-application.ts";
import { writeSourcesSkills } from "../reconciliation/sources-skill.ts";
import type { PreparedReconciliation } from "../reconciliation/reconcile-command.ts";
import { planSync, type SyncPlan } from "../reconciliation/sync-command.ts";
import { ExtensionContributions } from "../slots/extension-slots.ts";
import { makeCommandSnapshot, type CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";

/** What a sync of one target plans from a snapshot, which a switch compares before and after it. */
const planTarget = (
  stateOptions: StateOptions,
  cwd: string,
  snapshot: CommandSnapshot,
  selector: Selector,
) =>
  planSync(
    stateOptions,
    { apply: true, cwd, includeOptional: false, noDocs: false, selector },
    snapshot,
  );

/** The links a target's sync plans. */
const linksOf = (plan: SyncPlan): ReadonlyArray<PreparedReconciliation> =>
  // Only `--no-adapters` plans no links, and a switch never passes it.
  [plan.resources].filter(Predicate.isNotUndefined);

/** What a sync of the user target and of each project plans from one snapshot. */
type TargetPlans = { readonly user: SyncPlan; readonly projects: ReadonlyArray<SyncPlan> };

const planAll = (stateOptions: StateOptions, cwd: string, snapshot: CommandSnapshot) =>
  Effect.all({
    user: planTarget(stateOptions, cwd, snapshot, { _tag: "user" }),
    projects: Effect.forEach(snapshot.state.data.projects, ({ name }) =>
      planTarget(stateOptions, cwd, snapshot, { _tag: "project", projectName: name }),
    ),
  });

/**
 * Only what a plan does to the links of one built-in source, so a switch applies no other pending
 * change: each link it creates, adopts, removes or forgets, another link it replaces, and the
 * folders its new links need.
 */
const onlySource = (plan: ReconciliationPlan, sourceId: string): ReconciliationPlan => {
  const isOwn = (action: ReconciliationAction) =>
    action._tag !== "directory-create" && action.evidence.address.sourceRegistrationId === sourceId;
  const created = plan.units
    .flatMap((unit) => unit.actions)
    .flatMap((action) =>
      action._tag === "link-create" && isOwn(action) ? [action.destinationPath] : [],
    );
  return {
    ...plan,
    units: plan.units.map((unit) => ({
      ...unit,
      actions: unit.actions.filter((action) =>
        action._tag === "directory-create"
          ? created.some((path) => path.startsWith(`${action.directoryPath}/`))
          : isOwn(action) ||
            (action._tag === "link-remove" && created.includes(action.destinationPath)),
      ),
    })),
  };
};

/** Why one planned action did not happen; nothing for one that did. */
const failureOf = (outcome: ReconciliationActionOutcome) => {
  if (outcome._tag === "applied") return [];
  // Coverage skip: an entry of an interrupted change that recovery could not settle; the
  // application tests cover it, and it always has a destination.
  /* v8 ignore else -- @preserve */
  if (outcome._tag === "failed") return [{ path: outcome.path, message: outcome.message }];
  /* v8 ignore start -- @preserve */
  const { action } = outcome;
  return "destinationPath" in action
    ? [{ path: action.destinationPath, message: outcome.reason }]
    : [];
  /* v8 ignore stop -- @preserve */
};

/** Why a plan links no skill of one built-in source where it should: what is in the way. */
const obstaclesOf = (plan: ReconciliationPlan, sourceId: string) =>
  plan.units
    .flatMap((unit) => unit.conflicts)
    .flatMap((conflict) => {
      if (conflict._tag === "destination-directory-conflict")
        return [
          {
            path: conflict.observation.destinationPath,
            message: "An entry Tack cannot use is where the agent's folder belongs.",
          },
        ];
      return addressesOf(conflict).some((address) => address.sourceRegistrationId === sourceId)
        ? [
            {
              path: conflict.destinationPath,
              message: "An entry that is not the link Tack would write is in the way.",
            },
          ]
        : [];
    });

/** The resources whose link a conflict prevents. */
const addressesOf = (
  conflict: Exclude<ReconciliationConflict, { readonly _tag: "destination-directory-conflict" }>,
): ReadonlyArray<LinkableAddress> => {
  if (conflict._tag === "foreign-destination") return conflict.addresses;
  // Coverage skip: no relative link exists only between two Windows drives.
  /* v8 ignore else -- @preserve */
  if (conflict._tag === "managed-link-drift") return [conflict.evidence.address];
  /* v8 ignore next -- @preserve */
  return [conflict.address];
};

/**
 * Applies only what some plans do to the links of one built-in source, and reports each link it
 * made, each it removed and each it could not change.
 */
const applySource = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  prepared: ReadonlyArray<PreparedReconciliation>,
  sourceId: string,
) {
  const plans = prepared.map(({ plan }) => onlySource(plan, sourceId));
  const units = yield* runPreparedBatch(writer, plans.flatMap(preparedBatchOfPlan), (ledger) =>
    Effect.forEach(plans, (plan) => applyReconciliationUnits(ledger, plan)),
  );
  const outcomes = units.flat().flatMap((unit) => unit.actions);
  const applied = outcomes.flatMap(({ _tag, action }) => (_tag === "applied" ? [action] : []));
  return {
    linked: applied
      .flatMap((action) =>
        action._tag === "link-create" || action._tag === "link-adopt"
          ? [action.destinationPath]
          : [],
      )
      .sort(compareCodeUnits),
    unlinked: applied
      .flatMap((action) => (action._tag === "link-remove" ? [action.destinationPath] : []))
      .sort(compareCodeUnits),
    failures: outcomes.flatMap(failureOf),
  };
});

/**
 * Brings the sources skills of some targets in line with a switch: rewrites each one that was
 * current before it, so the switch alone leaves none stale, and leaves one that another change
 * already outdated to the sync that owes it. It returns the projects a sync still has to bring in
 * line.
 */
const settleTargets = Effect.fnUntraced(function* (
  plansBefore: TargetPlans,
  plansAfter: TargetPlans,
) {
  const before = [plansBefore.user, ...plansBefore.projects];
  const after = [plansAfter.user, ...plansAfter.projects];
  const current = new Set(
    before
      .flatMap((plan) => plan.sourcesSkills)
      .flatMap((report) => (report.state === "current" ? [report.path] : [])),
  );
  const planned = after.flatMap(linksOf).map((links) => links.sourcesSkills);
  for (const { skills, ...folders } of planned) {
    const refreshed = skills.filter((skill) => current.has(skill.entry.skillFilePath));
    if (refreshed.length > 0) yield* writeSourcesSkills({ ...folders, skills: refreshed }, []);
  }
  const listed = new Set(
    planned.flatMap(({ skills }) => skills.map((skill) => skill.entry.skillFilePath)),
  );
  const left = before
    .flatMap(linksOf)
    .flatMap((links) => links.sourcesSkills.skills)
    .filter((skill) => listed.has(skill.entry.skillFilePath) === false);
  return [
    ...new Set([
      ...after
        .flatMap((plan) => plan.mounts)
        .flatMap((plan) => plan.actions)
        .flatMap((action) => (action.action === "keep" ? [] : [action.evidence.projectName])),
      ...left.flatMap(({ namespace }) =>
        namespace._tag === "project" ? [namespace.projectName] : [],
      ),
    ]),
  ].sort(compareCodeUnits);
});

/**
 * Switches an extension on, once what it needs is installed, then links its built-in skills, and
 * nothing else a sync would change. A link it cannot make is reported, and the same command tries
 * again. A sync makes its mounts, and the change names the projects that need one.
 *
 * @param slots - The extension's slots, which a run that started with it off has not loaded.
 */
export const switchExtensionOn = Effect.fn("switches.switchExtensionOn")(function* (
  stateOptions: StateOptions,
  extension: ExtensionId,
  options: { readonly cwd: string; readonly slots: ExtensionSlots },
) {
  yield* requireInstallable(extension);
  const contributions = (yield* ExtensionContributions).filter(({ id }) => id !== extension);
  const sourceId = builtinSourceIdOf(extension);
  return yield* withCommandWriter(
    stateOptions,
    (writer, snapshot) =>
      Effect.gen(function* () {
        const before = yield* planAll(stateOptions, options.cwd, snapshot);
        const change = yield* writer.checkpoint((state) =>
          Effect.succeed(switchedState(state, extension, true)),
        );
        const after = yield* planAll(
          stateOptions,
          options.cwd,
          yield* makeCommandSnapshot(writer.current(), snapshot),
        );
        const projects = change.changed === true ? yield* settleTargets(before, after) : [];
        const prepared = linksOf(after.user);
        const { linked, failures } = yield* applySource(writer, prepared, sourceId);
        const missing = [
          ...prepared.flatMap(({ plan }) => obstaclesOf(plan, sourceId)),
          ...failures,
        ];
        return {
          ...change,
          ...(linked.length === 0 ? {} : { linked }),
          ...(missing.length === 0 ? {} : { failures: missing }),
          ...(projects.length === 0 ? {} : { projects }),
        } satisfies ExtensionChange;
      }).pipe(Effect.provideService(ExtensionContributions, [...contributions, options.slots])),
    true,
  );
});

/**
 * Switches an extension off: removes the links of its built-in skills, and nothing else a sync would
 * change, then clears the switch. A link it cannot remove leaves the switch on, so the same command
 * tries again. It keeps the extension's mounts, which the change names, and its data.
 */
export const switchExtensionOff = Effect.fn("switches.switchExtensionOff")(function* (
  stateOptions: StateOptions,
  extension: ExtensionId,
  cwd: string,
) {
  return yield* withCommandWriter(
    stateOptions,
    (writer, snapshot) =>
      Effect.gen(function* () {
        const off = switchedState(snapshot.state, extension, false);
        const offSnapshot = yield* makeCommandSnapshot(off.state, snapshot);
        const before = yield* planAll(stateOptions, cwd, snapshot);
        const after = yield* planAll(stateOptions, cwd, offSnapshot);
        const { unlinked, failures } = yield* applySource(
          writer,
          linksOf(after.user),
          builtinSourceIdOf(extension),
        );
        const kept = managedMountsOf(writer.current().data.links)
          .flatMap((mount) => (ownerOf(mount) === extension ? [mount.destinationPath] : []))
          .sort(compareCodeUnits);
        const links = {
          ...(unlinked.length === 0 ? {} : { unlinked }),
          ...(failures.length === 0 ? {} : { failures }),
          ...(kept.length === 0 ? {} : { kept }),
        };
        if (failures.length > 0 || off.value.changed === false) {
          const enabledExtensions = enabledExtensionsOf(writer.current());
          return {
            kind: "extension-change",
            extension,
            enabled: enabledExtensions.includes(extension),
            changed: false,
            enabledExtensions,
            ...links,
          } satisfies ExtensionChange;
        }
        const change = yield* writer.checkpoint((state) =>
          Effect.succeed(switchedState(state, extension, false)),
        );
        const projects = yield* settleTargets(before, after);
        return {
          ...change,
          ...links,
          ...(projects.length === 0 ? {} : { projects }),
        } satisfies ExtensionChange;
      }),
    true,
  );
});
