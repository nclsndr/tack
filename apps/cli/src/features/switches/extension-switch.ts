import { builtinSourceIdOf, type ExtensionId } from "@tackup/definitions";
import { Array as Arr, Effect, FileSystem, Option, Predicate } from "effect";
import { agentAdapterDescriptor } from "../../domain/agents/agent-adapter.ts";
import { compareCodeUnits } from "../../domain/identity/ordering.ts";
import { managedLinksOf } from "../../domain/links/link-record-schema.ts";
import { managedLinkTargetIdentity } from "../../domain/links/managed-link-schema.ts";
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
import { planReconciliation } from "../reconciliation/reconciliation.ts";
import { writeSourcesSkills } from "../reconciliation/sources-skill.ts";
import type { PreparedReconciliation } from "../reconciliation/reconcile-command.ts";
import { planSync, type SyncPlan } from "../reconciliation/sync-command.ts";
import { makeCommandSnapshot, type CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";

/** What a sync of one target plans from a snapshot, which a switch compares before and after it. */
const planTarget = (
  stateOptions: StateOptions,
  cwd: string,
  snapshot: CommandSnapshot,
  selector: Selector,
) => planSync(stateOptions, { apply: true, cwd, includeOptional: false, selector }, snapshot);

/** The links a target's sync plans. */
const linksOf = (plan: SyncPlan): ReadonlyArray<PreparedReconciliation> =>
  // Only `--no-adapters` plans no links, and a switch never passes it.
  [plan.resources].filter(Predicate.isNotUndefined);

/** The registration IDs of some extensions' built-in sources. */
type BuiltinSources = ReadonlySet<string>;

const builtinSourcesOf = (extensions: ReadonlyArray<ExtensionId>): BuiltinSources =>
  new Set(extensions.map(builtinSourceIdOf));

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
 * Only what a plan does to the links of some built-in sources, so a switch applies no other pending
 * change: each link it creates, adopts, removes or forgets, another link it replaces, and the
 * folders its new links need.
 */
const onlySources = (plan: ReconciliationPlan, sources: BuiltinSources): ReconciliationPlan => {
  const isOwn = (action: ReconciliationAction) =>
    action._tag !== "directory-create" && sources.has(action.evidence.address.sourceRegistrationId);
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

/**
 * The removal of some built-in sources' links recorded for the same home under another spelling. A
 * fixed user profile targets the real path of the home, while a link made before it keeps the path
 * as it was given, which a plan of the user target then does not cover.
 */
const planOtherSpellings = Effect.fnUntraced(function* (
  { state }: CommandSnapshot,
  planned: ReadonlyArray<PreparedReconciliation>,
  sources: BuiltinSources,
) {
  const fs = yield* FileSystem.FileSystem;
  // A home that is gone is the same as none.
  const realHome = (home: string) => Effect.option(fs.realPath(home));
  const covered = planned.flatMap(({ plan }) => plan.units.map(({ target }) => target));
  const selected = planned.flatMap(({ selection }) => selection.targets);
  const homes = new Set(
    Arr.getSomes(yield* Effect.forEach(selected, ({ canonicalPath }) => realHome(canonicalPath))),
  );
  const identities = new Set(covered.map(managedLinkTargetIdentity));
  const links = yield* Effect.filter(managedLinksOf(state.data.links), ({ address, target }) =>
    target._tag === "user" &&
    sources.has(address.sourceRegistrationId) &&
    identities.has(managedLinkTargetIdentity(target)) === false
      ? Effect.map(
          realHome(target.canonicalPath),
          Option.exists((home) => homes.has(home)),
        )
      : Effect.succeed(false),
  );
  return yield* planReconciliation({
    adapters: links.map(({ adapter }) => agentAdapterDescriptor(adapter)),
    catalogEntries: [],
    managedLinks: links,
    namespaces: [
      {
        namespace: { _tag: "user" },
        resolution: { groups: [], optionalSkips: [], requestBlockers: [] },
        targets: links.map(({ target }) => target),
      },
    ],
  });
});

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

/** Why a plan links no skill of some built-in sources where it should: what is in the way. */
const obstaclesOf = (plan: ReconciliationPlan, sources: BuiltinSources) =>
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
      return addressesOf(conflict).some((address) => sources.has(address.sourceRegistrationId))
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
 * Applies only what some plans do to the links of some built-in sources, and reports each link it
 * made, each it removed and each it could not change.
 */
const applySources = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  planned: ReadonlyArray<ReconciliationPlan>,
  sources: BuiltinSources,
) {
  const plans = planned.map((plan) => onlySources(plan, sources));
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
 * Switches extensions on, once what they need is installed, then links their built-in skills, and
 * nothing else a sync would change. One that cannot be installed leaves every switch as it was. A
 * link it cannot make is reported, and the same command tries again. A sync makes their mounts, and
 * the change names the projects that need one.
 */
export const switchExtensionsOn = Effect.fn("switches.switchExtensionsOn")(function* (
  stateOptions: StateOptions,
  extensions: ReadonlyArray<ExtensionId>,
  cwd: string,
) {
  yield* requireInstallable(extensions);
  const sources = builtinSourcesOf(extensions);
  return yield* withCommandWriter(
    stateOptions,
    (writer, snapshot) =>
      Effect.gen(function* () {
        const before = yield* planAll(stateOptions, cwd, snapshot);
        const change = yield* writer.checkpoint((state) =>
          Effect.succeed(switchedState(state, extensions, true)),
        );
        const after = yield* planAll(
          stateOptions,
          cwd,
          yield* makeCommandSnapshot(writer.current(), snapshot),
        );
        const projects = change.changed.length > 0 ? yield* settleTargets(before, after) : [];
        const prepared = linksOf(after.user);
        const { linked, failures } = yield* applySources(
          writer,
          prepared.map(({ plan }) => plan),
          sources,
        );
        const missing = [
          ...prepared.flatMap(({ plan }) => obstaclesOf(plan, sources)),
          ...failures,
        ];
        return {
          ...change,
          ...(linked.length === 0 ? {} : { linked }),
          ...(missing.length === 0 ? {} : { failures: missing }),
          ...(projects.length === 0 ? {} : { projects }),
        } satisfies ExtensionChange;
      }),
    true,
  );
});

/**
 * Switches extensions off: removes the links of their built-in skills, and nothing else a sync would
 * change, then clears the switches. A link it cannot remove leaves every switch on, so the same
 * command tries again. It keeps the extensions' mounts, which the change names, and their data.
 */
export const switchExtensionsOff = Effect.fn("switches.switchExtensionsOff")(function* (
  stateOptions: StateOptions,
  extensions: ReadonlyArray<ExtensionId>,
  cwd: string,
) {
  return yield* withCommandWriter(
    stateOptions,
    (writer, snapshot) =>
      Effect.gen(function* () {
        const off = switchedState(snapshot.state, extensions, false);
        const offSnapshot = yield* makeCommandSnapshot(off.state, snapshot);
        const before = yield* planAll(stateOptions, cwd, snapshot);
        const after = yield* planAll(stateOptions, cwd, offSnapshot);
        const sources = builtinSourcesOf(extensions);
        const prepared = linksOf(after.user);
        const { unlinked, failures } = yield* applySources(
          writer,
          [
            ...prepared.map(({ plan }) => plan),
            yield* planOtherSpellings(snapshot, prepared, sources),
          ],
          sources,
        );
        const kept = managedMountsOf(writer.current().data.links)
          .flatMap((mount) =>
            extensions.some((id) => id === ownerOf(mount)) ? [mount.destinationPath] : [],
          )
          .sort(compareCodeUnits);
        const links = {
          ...(unlinked.length === 0 ? {} : { unlinked }),
          ...(failures.length === 0 ? {} : { failures }),
          ...(kept.length === 0 ? {} : { kept }),
        };
        if (failures.length > 0 || off.value.changed.length === 0) {
          return {
            kind: "extension-change",
            extensions,
            changed: [],
            enabledExtensions: enabledExtensionsOf(writer.current()),
            ...links,
          } satisfies ExtensionChange;
        }
        const change = yield* writer.checkpoint((state) =>
          Effect.succeed(switchedState(state, extensions, false)),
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
