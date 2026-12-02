import { builtinSourceIdOf, type ExtensionId } from "@tackup/definitions";
import { Effect } from "effect";
import { compareCodeUnits } from "../../domain/identity/ordering.ts";
import { managedMountsOf, ownerOf } from "../../domain/links/mount-schema.ts";
import type { ReconciliationActionOutcome } from "../../domain/reconciliation/reconciliation-application-schema.ts";
import type { ReconciliationPlan } from "../../domain/reconciliation/reconciliation-schema.ts";
import type { Selector } from "../../domain/projects/project-schema.ts";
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
  // Coverage skip: only `--no-adapters` plans no links, and a switch never passes it.
  /* v8 ignore next -- @preserve */
  plan.resources === undefined ? [] : [plan.resources];

/** What a sync of each project plans from a snapshot. It needs no home: it reaches no user target. */
const planProjects = (stateOptions: StateOptions, cwd: string, snapshot: CommandSnapshot) =>
  Effect.forEach(snapshot.state.data.projects, ({ name }) =>
    planTarget(stateOptions, cwd, snapshot, { _tag: "project", projectName: name }),
  );

/** Only what a plan does to the links of one built-in source: their removal, and nothing else. */
const removalsOf = (plan: ReconciliationPlan, sourceId: string): ReconciliationPlan => ({
  ...plan,
  units: plan.units.map((unit) => ({
    ...unit,
    actions: unit.actions.filter(
      (action) =>
        (action._tag === "link-remove" || action._tag === "evidence-retire") &&
        action.evidence.address.sourceRegistrationId === sourceId,
    ),
  })),
});

/** Why one planned removal did not happen; nothing for one that did. */
const failureOf = (outcome: ReconciliationActionOutcome) => {
  if (outcome._tag === "applied") return [];
  if (outcome._tag === "failed") return [{ path: outcome.path, message: outcome.message }];
  // Coverage skip: an entry of an interrupted change that recovery could not settle; the
  // application tests cover it, and no plan of removals holds a folder to create.
  /* v8 ignore start -- @preserve */
  const { action } = outcome;
  return "destinationPath" in action
    ? [{ path: action.destinationPath, message: outcome.reason }]
    : [];
  /* v8 ignore stop -- @preserve */
};

/** Removes the links of an extension's built-in skills, and reports each removed and each left. */
const unlinkSkills = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  plans: ReadonlyArray<ReconciliationPlan>,
) {
  const units = yield* runPreparedBatch(writer, plans.flatMap(preparedBatchOfPlan), (ledger) =>
    Effect.forEach(plans, (plan) => applyReconciliationUnits(ledger, plan)),
  );
  const outcomes = units.flat().flatMap((unit) => unit.actions);
  return {
    unlinked: outcomes
      .flatMap((outcome) =>
        outcome._tag === "applied" && outcome.action._tag === "link-remove"
          ? [outcome.action.destinationPath]
          : [],
      )
      .sort(compareCodeUnits),
    notUnlinked: outcomes.flatMap(failureOf),
  };
});

/**
 * Brings the sources skills of some targets in line with a switch: rewrites each one that was
 * current before it, so the switch alone leaves none stale, and leaves one that another change
 * already outdated to the sync that owes it. It returns the projects a sync still has to bring in
 * line.
 */
const settleTargets = Effect.fnUntraced(function* (
  before: ReadonlyArray<SyncPlan>,
  after: ReadonlyArray<SyncPlan>,
) {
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
 * Switches an extension on, once what it needs is installed. It links nothing: a sync links its
 * skills and its mounts, and the change names the projects that need one.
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
  return yield* withCommandWriter(
    stateOptions,
    (writer, snapshot) =>
      Effect.gen(function* () {
        const before = yield* planProjects(stateOptions, options.cwd, snapshot);
        const change = yield* writer.checkpoint((state) =>
          Effect.succeed(switchedState(state, extension, true)),
        );
        if (change.changed === false) return change;
        // The user's sources skill lists the extension's skills, so it waits for the sync that links them.
        const projects = yield* settleTargets(
          before,
          yield* planProjects(
            stateOptions,
            options.cwd,
            yield* makeCommandSnapshot(writer.current(), snapshot),
          ),
        );
        return { ...change, ...(projects.length === 0 ? {} : { projects }) };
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
        const planBoth = (from: CommandSnapshot) =>
          Effect.all({
            user: planTarget(stateOptions, cwd, from, { _tag: "user" }),
            projects: planProjects(stateOptions, cwd, from),
          });
        const before = yield* planBoth(snapshot);
        const after = yield* planBoth(offSnapshot);
        const { unlinked, notUnlinked } = yield* unlinkSkills(
          writer,
          linksOf(after.user).map(({ plan }) => removalsOf(plan, builtinSourceIdOf(extension))),
        );
        const kept = managedMountsOf(writer.current().data.links)
          .flatMap((mount) => (ownerOf(mount) === extension ? [mount.destinationPath] : []))
          .sort(compareCodeUnits);
        const links = {
          ...(unlinked.length === 0 ? {} : { unlinked }),
          ...(notUnlinked.length === 0 ? {} : { notUnlinked }),
          ...(kept.length === 0 ? {} : { kept }),
        };
        if (notUnlinked.length > 0 || off.value.changed === false) {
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
        const projects = yield* settleTargets(
          [before.user, ...before.projects],
          [after.user, ...after.projects],
        );
        return {
          ...change,
          ...links,
          ...(projects.length === 0 ? {} : { projects }),
        } satisfies ExtensionChange;
      }),
    true,
  );
});
