import { builtinSourceIdOf, type ExtensionId, compareCodeUnits } from "@tackup/definitions";
import { labelSharers, refuseSharedLabel } from "../sources/source.ts";
import { refuseTakenNames } from "../sources/catalog.ts";
import { Array as Arr, Effect, FileSystem, Option, Predicate } from "effect";
import { adapterDescriptor } from "../../domain/adapters/adapter.ts";
import { managedLinksOf, type LinkRecord } from "../../domain/links/link-record-schema.ts";
import type { ManagedLinkTarget } from "../../domain/links/managed-link-schema.ts";
import { managedMountsOf, ownerOf } from "../../domain/links/mount-schema.ts";
import type { ReconciliationActionOutcome } from "../../domain/reconciliation/reconciliation-application-schema.ts";
import type {
  ReconciliationAction,
  ReconciliationConflict,
  ReconciliationPlan,
} from "../../domain/reconciliation/reconciliation-schema.ts";
import type { Selector } from "../../domain/projects/project-schema.ts";
import { profileApplicationFor } from "../../domain/profiles/profile-application.ts";
import {
  catalogLinkableEntries,
  type LinkableAddress,
} from "../../domain/sources/catalog-schema.ts";
import type { StateCheckpointWriter, StateOptions } from "../../services/state-store.ts";
import {
  enabledExtensionsOf,
  requireInstallable,
  switchedState,
  type ExtensionChange,
  type GuidanceLinksLeft,
} from "../extensions/extensions.ts";
import { linkTargetsOf, selectTargets } from "../projects/project.ts";
import { resolveEffectiveAdapters } from "../reconciliation/adapter.ts";
import { runPreparedBatch } from "../links/link-engine.ts";
import {
  applyReconciliationUnits,
  preparedBatchOfPlan,
} from "../reconciliation/reconciliation-application.ts";
import { planReconciliation } from "../reconciliation/reconciliation.ts";
import {
  pruneUnlinkedGeneratedSkills,
  writeGeneratedSkills,
  type GeneratedSkill,
} from "../reconciliation/generated-skills.ts";
import { generatedSkillRegistrationId } from "../../domain/generated/generated-skill.ts";
import { guidanceSkillNames } from "../../domain/generated/guidance-skill.ts";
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
  linkingBuiltins?: BuiltinSources,
) =>
  planSync(
    stateOptions,
    { apply: true, cwd, selector, ...(linkingBuiltins === undefined ? {} : { linkingBuiltins }) },
    snapshot,
  );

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

/**
 * What a sync of every target plans from one snapshot; `linking` names the built-in sources whose
 * skills the switch links for the user itself, which the user's plan counts as linked.
 */
const planAll = (
  stateOptions: StateOptions,
  cwd: string,
  snapshot: CommandSnapshot,
  linking?: BuiltinSources,
) =>
  Effect.all({
    user: planTarget(stateOptions, cwd, snapshot, { _tag: "user" }, linking),
    projects: Effect.forEach(snapshot.state.data.projects, ({ name }) =>
      planTarget(stateOptions, cwd, snapshot, { _tag: "project", projectName: name }),
    ),
  });

/** The skills each of some targets' syncs generates, with the folders they are written to. */
const generatedOf = (plans: ReadonlyArray<SyncPlan>) =>
  plans.flatMap(linksOf).map((links) => links.generatedSkills);

/** Whether a generated skill is the guidance skill of one of some built-in sources. */
const guidesOneOf = (sources: BuiltinSources) => (skill: GeneratedSkill) =>
  skill.guidanceOf !== undefined && sources.has(skill.guidanceOf);

/** The names of the guidance skills of some built-in sources, which a switch links or unlinks. */
const guidanceNamesOf = (plans: TargetPlans, sources: BuiltinSources): ReadonlySet<string> =>
  new Set(
    generatedOf([plans.user, ...plans.projects])
      .flatMap(({ skills }) => skills)
      .filter(guidesOneOf(sources))
      .map((skill) => skill.entry.address.name),
  );

/** Writes the guidance skills of some switched-on built-in sources, before a switch links them. */
const writeSwitchedGuidance = Effect.fnUntraced(function* (
  plans: TargetPlans,
  sources: BuiltinSources,
) {
  for (const { skills, ...folders } of generatedOf([plans.user, ...plans.projects])) {
    const guidance = skills.filter(guidesOneOf(sources));
    if (guidance.length > 0) yield* writeGeneratedSkills({ ...folders, skills: guidance }, []);
  }
});

/**
 * Whether a switch of some built-in sources links or unlinks a resource: one of theirs, or one of
 * their guidance skills, named in `guidance`.
 */
const switches = (
  address: LinkableAddress,
  sources: BuiltinSources,
  guidance: ReadonlySet<string>,
) =>
  sources.has(address.sourceRegistrationId) ||
  (address.sourceRegistrationId === generatedSkillRegistrationId && guidance.has(address.name));

/**
 * Only what a plan does to the links of some built-in sources and of their guidance skills, named in
 * `guidance`, so a switch applies no other pending change: each link it creates, adopts, removes or
 * forgets, another link it replaces, and the folders its new links need.
 */
const onlySources = (
  plan: ReconciliationPlan,
  sources: BuiltinSources,
  guidance: ReadonlySet<string>,
): ReconciliationPlan => {
  const isOwn = (action: ReconciliationAction) =>
    action._tag !== "directory-create" && switches(action.evidence.address, sources, guidance);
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
 * The plan of exactly some built-in sources' skills for the user, whatever a fixed user profile
 * holds. Only their own links are evidence, so any other link at their place is left and reported.
 * It targets the home as their links spell it, because a profile applied since then targets the
 * real path of the home, or else as this run spells it.
 */
const planBuiltinSkills = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  cwd: string,
  { state, catalog }: CommandSnapshot,
  sources: BuiltinSources,
) {
  const fs = yield* FileSystem.FileSystem;
  const own = managedLinksOf(state.data.links).filter(
    ({ address, target }) => target._tag === "user" && sources.has(address.sourceRegistrationId),
  );
  // Without its profile, the state selects the home as this run spells it.
  const profileFree = { ...state, data: { ...state.data, profileApplications: [] } };
  const selected = linkTargetsOf(
    yield* selectTargets(profileFree, stateOptions, { cwd, selector: { _tag: "user" } }),
  );
  // A home that is gone is the same as none.
  const realHomes = (targets: ReadonlyArray<ManagedLinkTarget>) =>
    Effect.forEach(targets, ({ canonicalPath }) => Effect.option(fs.realPath(canonicalPath)));
  const homes = new Set(Arr.getSomes(yield* realHomes(selected)));
  const real = yield* realHomes(own.map(({ target }) => target));
  const recorded = own.flatMap(({ target }, index) =>
    Option.exists(real[index] ?? Option.none(), (home) => homes.has(home)) ? [target] : [],
  );
  const entries = catalogLinkableEntries(yield* catalog).filter((entry) =>
    sources.has(entry.sourceRegistrationId),
  );
  return yield* planReconciliation({
    adapters: (yield* resolveEffectiveAdapters(state.data.enabledAdapters)).map(adapterDescriptor),
    catalogEntries: entries,
    managedLinks: own,
    namespaces: [
      {
        namespace: { _tag: "user" },
        resolution: { groups: [], requestBlockers: [] },
        generated: entries,
        targets: recorded.length === 0 ? selected : recorded,
      },
    ],
  });
});

/**
 * What a switch does to the user's links of some built-in sources and their guidance skills: what
 * the user sync plans for them. A fixed user profile's inventory never holds the sources' own
 * skills, so under one they get their own plan, and the user sync's plan gives only their guidance
 * skills, at the home the profile targets.
 */
const planSwitch = (
  stateOptions: StateOptions,
  cwd: string,
  snapshot: CommandSnapshot,
  user: SyncPlan,
  {
    sources,
    guidance,
  }: { readonly sources: BuiltinSources; readonly guidance: ReadonlySet<string> },
) => {
  const synced = linksOf(user).map(({ plan }) => plan);
  return profileApplicationFor(snapshot.state, { _tag: "user" }) === undefined
    ? Effect.succeed(synced)
    : planBuiltinSkills(stateOptions, cwd, snapshot, sources).pipe(
        Effect.map((plan) => [plan, ...synced.map((own) => onlySources(own, new Set(), guidance))]),
      );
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

/** Why a plan links no skill of some built-in sources where it should: what is in the way. */
const obstaclesOf = (
  plan: ReconciliationPlan,
  sources: BuiltinSources,
  guidance: ReadonlySet<string>,
) =>
  plan.units
    .flatMap((unit) => unit.conflicts)
    .flatMap((conflict) => {
      if (conflict._tag === "destination-directory-conflict")
        return [
          {
            path: conflict.observation.destinationPath,
            message: "An entry Tack cannot use is where the folder of an agent harness belongs.",
          },
        ];
      return addressesOf(conflict).some((address) => switches(address, sources, guidance))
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
 * Applies only what some plans do to the links of some built-in sources and of their guidance
 * skills, and reports each link it made, each it removed and each it could not change.
 */
const applySources = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  planned: ReadonlyArray<ReconciliationPlan>,
  sources: BuiltinSources,
  guidance: ReadonlySet<string>,
) {
  const plans = planned.map((plan) => onlySources(plan, sources, guidance));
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
 * Brings the guidance skills of some targets in line with a switch: rewrites each one that was
 * current before it, so the switch alone leaves none stale, and leaves one that another change
 * already outdated to the sync that owes it. It returns the projects a sync still has to bring in
 * line, and the guidance skills a project no longer needs, whose links stay until that sync.
 */
const settleTargets = Effect.fnUntraced(function* (
  plansBefore: TargetPlans,
  plansAfter: TargetPlans,
) {
  const before = [plansBefore.user, ...plansBefore.projects];
  const after = [plansAfter.user, ...plansAfter.projects];
  const current = new Set(
    before
      .flatMap((plan) => plan.generatedSkills)
      .flatMap((report) => (report.state === "current" ? [report.path] : [])),
  );
  const planned = generatedOf(after);
  for (const { skills, ...folders } of planned) {
    const refreshed = skills.filter((skill) => current.has(skill.entry.skillFilePath));
    if (refreshed.length > 0) yield* writeGeneratedSkills({ ...folders, skills: refreshed }, []);
  }
  const listed = new Set(
    planned.flatMap(({ skills }) => skills.map((skill) => skill.entry.skillFilePath)),
  );
  const listedBefore = new Set(
    generatedOf(before).flatMap(({ skills }) => skills.map((skill) => skill.entry.skillFilePath)),
  );
  // A guidance skill a project no longer needs, or newly needs, such as that of a source it links
  // only through a docs mount: the switch unlinks or links neither, a sync of the project does.
  const unneeded = generatedOf(before)
    .flatMap(({ skills }) => skills)
    .filter((skill) => listed.has(skill.entry.skillFilePath) === false);
  const left = [
    ...unneeded,
    ...planned
      .flatMap(({ skills }) => skills)
      .filter((skill) => listedBefore.has(skill.entry.skillFilePath) === false),
  ];
  return {
    projects: [
      ...new Set([
        ...after
          .flatMap((plan) => plan.mounts)
          .flatMap((plan) => plan.actions)
          .flatMap((action) => (action.action === "keep" ? [] : [action.evidence.projectName])),
        ...left.flatMap(({ namespace }) =>
          namespace._tag === "project" ? [namespace.projectName] : [],
        ),
      ]),
    ].sort(compareCodeUnits),
    unneeded,
  };
});

/**
 * The links of the guidance skills in `unneeded` that a project still holds, by project and then
 * skill name: a switch leaves them to the sync of that project.
 */
const guidanceLinksLeft = (
  links: ReadonlyArray<LinkRecord>,
  unneeded: ReadonlyArray<GeneratedSkill>,
): ReadonlyArray<GuidanceLinksLeft> => {
  const names = new Map<string, Set<string>>();
  for (const { namespace, entry } of unneeded)
    if (namespace._tag === "project")
      names.set(
        namespace.projectName,
        (names.get(namespace.projectName) ?? new Set()).add(entry.address.name),
      );
  return [...names]
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .flatMap(([project, skills]) => {
      const held = managedLinksOf(links).filter(
        ({ address, target }) =>
          target._tag === "project-root" &&
          target.projectName === project &&
          address.sourceRegistrationId === generatedSkillRegistrationId &&
          skills.has(address.name),
      );
      return held.length === 0
        ? []
        : [
            {
              project,
              skills: [...new Set(held.map(({ address }) => address.name))].sort(compareCodeUnits),
              links: held.length,
            },
          ];
    });
};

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
        // The state the switch writes, planned before it is written: a label of a built-in source
        // that a registered source declares, a name of one of its skills that a registered
        // source's skill holds, or a skill named like a guidance skill the switch generates, which
        // every plan refuses, leaves everything as it was.
        const on = switchedState(snapshot.state, extensions, true);
        const onSnapshot = yield* makeCommandSnapshot(on.state, snapshot);
        // A built-in source whose label another source declares shares it, as the label
        // resolution of the switched state found: none of them would keep it.
        const present = yield* onSnapshot.sourceInspections;
        yield* Effect.forEach(
          present.flatMap((inspection) =>
            inspection.status === "healthy" && sources.has(inspection.registration.id)
              ? [inspection]
              : [],
          ),
          (inspection) =>
            refuseSharedLabel({ inspection, sharing: labelSharers(inspection, present) }, [
              ["tack", "extension", "enable", ...extensions],
            ]),
        );
        yield* refuseTakenNames(yield* onSnapshot.catalog, (id) => sources.has(id));
        const after = yield* planAll(stateOptions, cwd, onSnapshot, sources);
        const change = yield* writer.checkpoint(() => Effect.succeed(on));
        const { projects } =
          change.changed.length > 0
            ? yield* settleTargets(before, after)
            : { projects: [] as ReadonlyArray<string> };
        yield* writeSwitchedGuidance(after, sources);
        const guidance = guidanceNamesOf(after, sources);
        const plans = yield* planSwitch(stateOptions, cwd, onSnapshot, after.user, {
          sources,
          guidance,
        });
        const { linked, failures } = yield* applySources(writer, plans, sources, guidance);
        const missing = [
          ...plans.flatMap((plan) => obstaclesOf(plan, sources, guidance)),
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
 * command tries again. It keeps the extensions' mounts, which the change names, and their data. The
 * folder of each guidance skill it unlinks goes from Tack's state with its last link.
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
        // The names come from the extensions' own sources, not from what the namespaces plan: a
        // guidance skill a namespace excluded since its last sync is planned nowhere, yet its link
        // is still there.
        const guidance = guidanceSkillNames(
          (yield* snapshot.sourceInspections).filter((inspection) =>
            sources.has(inspection.registration.id),
          ),
        );
        const linksBefore = writer.current().data.links;
        const { unlinked, failures } = yield* applySources(
          writer,
          yield* planSwitch(stateOptions, cwd, offSnapshot, after.user, { sources, guidance }),
          sources,
          guidance,
        );
        yield* pruneUnlinkedGeneratedSkills(
          writer.stateDirectory,
          linksBefore,
          writer.current().data.links,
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
        const { projects, unneeded } = yield* settleTargets(before, after);
        const guidanceLeft = guidanceLinksLeft(writer.current().data.links, unneeded);
        return {
          ...change,
          ...links,
          ...(projects.length === 0 ? {} : { projects }),
          ...(guidanceLeft.length === 0 ? {} : { guidanceLeft }),
        } satisfies ExtensionChange;
      }),
    true,
  );
});
