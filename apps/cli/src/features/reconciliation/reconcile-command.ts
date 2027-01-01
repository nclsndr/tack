import { profileDelivery } from "../../domain/profiles/profile-delivery.ts";
import { Effect } from "effect";
import type { AdapterId } from "../../domain/adapters/adapter-schema.ts";
import { resolveEffectiveAdapters } from "./adapter.ts";
import { choiceNamespaceIdentity } from "../../domain/choices/choice-schema.ts";
import { layersIn } from "../../domain/choices/profile-layer.ts";
import {
  collisionReasons,
  layerOverrides,
  type InitialSelection,
  type LayerOverride,
} from "../../domain/choices/selection.ts";
import { managedLinkTargetNamespace } from "../../domain/links/managed-link-schema.ts";
import { sortAndDedupeBy } from "../../domain/identity/ordering.ts";
import {
  linkTargetsOf,
  selectionEcho,
  selectTargets,
  type SelectionEcho,
} from "../projects/project.ts";
import { type Selector } from "../../domain/projects/project-schema.ts";
import {
  catalogCauses,
  concernsSource,
  layerCauses,
  noAdaptersCause,
  reconciliationPlanCauses,
  selectionRootCauses,
  sourceCauses,
  type PartialCause,
} from "./partial-cause.ts";
import {
  planReconciliation,
  plannedManagedLinks,
  plannerInputCore,
  type NamespaceDependencyResolution,
} from "./reconciliation.ts";
import type { ReconciliationPlan } from "../../domain/reconciliation/reconciliation-schema.ts";
import { selectedDependencyAddresses } from "../../domain/choices/dependency-resolution.ts";
import { quarantineIssue } from "../../domain/sources/catalog-report.ts";
import { resolveContextSelection } from "../../domain/profiles/profile-application.ts";
import { allChoices } from "../../domain/state/state-intent.ts";
import { resolveStateDirectory, type StateOptions } from "../../services/state-store.ts";
import {
  generatedSkillsFor,
  linksOfSource,
  plannedIn,
  withGeneratedSkills,
  type PlannedGeneratedSkills,
} from "./generated-skills.ts";
import type { CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { userLinkedExcludes, userLinksOf } from "./linked-for-user.ts";
import { selectionWarnings } from "./selection-warnings.ts";
import type { SetupWarning } from "../../domain/hints/setup-warnings.ts";
import { isLinkableAddress } from "../../domain/sources/catalog-schema.ts";
import { resolveSourceReference } from "../sources/source-reference.ts";
import { refuseTakenGeneratedNames } from "../sources/catalog.ts";
import { canonicalHome } from "../file-access.ts";

/** Invocation-scoped inputs for one complete Phase 2 reconciliation command. */
export type ReconcileCommandOptions = {
  readonly adapterOverride?: ReadonlyArray<AdapterId>;
  readonly apply: boolean;
  readonly cwd: string;
  readonly selector: Selector;
  /**
   * A source, by its label, registration ID or folder: the plan covers only this source's links and the sources
   * skills, and reports only the causes that concern it. Absent, every source is planned.
   */
  readonly source?: string;
  /** Write again the hook entries changed outside Tack, and adopt identical unrecorded ones. */
  readonly force?: boolean;
  /**
   * The built-in sources, by registration ID, whose skills the command links for the user itself,
   * under a fixed user profile too: the extension switch that turns them on plans them as linked.
   */
  readonly linkingBuiltins?: ReadonlySet<string>;
};

export type PreparedReconciliation = {
  readonly causes: ReadonlyArray<PartialCause>;
  /** The layer members of the planned namespaces that your excludes keep out. */
  readonly overrides: ReadonlyArray<LayerOverride>;
  readonly plan: ReconciliationPlan;
  readonly projectNames: ReadonlyArray<string>;
  readonly selection: SelectionEcho;
  /** The registration of the source the plan is limited to; absent when it covers every source. */
  readonly sourceRegistrationId?: string;
  /** The guidance skills of the planned namespaces, which the plan links. */
  readonly generatedSkills: PlannedGeneratedSkills;
  /** The setup warnings of the planned selection; they never make the plan partial. */
  readonly warnings: ReadonlyArray<SetupWarning>;
};

/**
 * Names the enabled profile layers behind the candidates of each collision a plan reports, and the
 * candidates that a selected resource requires.
 */
const withCollisionReasons = (
  plan: ReconciliationPlan,
  selections: ReadonlyArray<{ readonly selection: InitialSelection }>,
): ReconciliationPlan => ({
  ...plan,
  units: plan.units.map((unit) => ({
    ...unit,
    collisions: unit.collisions.map((collision) => ({
      ...collision,
      ...collisionReasons(selections, {
        namespace: managedLinkTargetNamespace(unit.target),
        addresses: collision.addresses,
      }),
    })),
  })),
});

export const prepareReconciliation = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  options: ReconcileCommandOptions,
  snapshot: CommandSnapshot,
) {
  const { state } = snapshot;
  // A skill named like a generated one stops every plan before it starts: nothing is linked.
  const catalog = yield* snapshot.catalog;
  yield* refuseTakenGeneratedNames(catalog);
  const selection = yield* selectTargets(state, stateOptions, {
    cwd: options.cwd,
    selector: options.selector,
  });
  const layers = yield* snapshot.profileLayers;
  const sourceRegistrationId =
    options.source === undefined
      ? undefined
      : (yield* resolveSourceReference(yield* snapshot.sourceInspections, options.source))
          .registration.id;
  const targets = linkTargetsOf(selection);
  const namespaces = sortAndDedupeBy(
    targets.map(managedLinkTargetNamespace),
    choiceNamespaceIdentity,
  );
  const selectedNamespaces = namespaces.map((namespace) => ({
    namespace,
    ...resolveContextSelection(
      state,
      catalog,
      layers,
      namespace,
      namespace._tag === "project"
        ? (state.data.projects.find((project) => project.name === namespace.projectName)?.roots ??
            [])
        : targets.filter((target) => target._tag === "user").map((target) => target.canonicalPath),
    ),
  }));
  const namespaceResolutions: ReadonlyArray<NamespaceDependencyResolution> = selectedNamespaces;
  const fixedIssues = selectedNamespaces.flatMap((selected): ReadonlyArray<PartialCause> => {
    const application = selected.application;
    if (application === undefined) return [];
    const issues = [...selected.issues];
    return issues.length === 0
      ? []
      : [
          {
            code: "profile-inventory-unresolved",
            subject: { namespace: selected.namespace, issues },
          },
        ];
  });
  const blocked = new Set(
    fixedIssues.flatMap((issue) =>
      issue.code === "profile-inventory-unresolved"
        ? [choiceNamespaceIdentity(issue.subject.namespace)]
        : [],
    ),
  );
  const enabledAdapters = yield* resolveEffectiveAdapters(state.data.enabledAdapters, {
    ...(options.adapterOverride === undefined ? {} : { adapterOverride: options.adapterOverride }),
  });
  const home = yield* canonicalHome(stateOptions.homeDirectory);
  const deliveryCauses = selectedNamespaces.flatMap((selected): ReadonlyArray<PartialCause> => {
    if (selected.application === undefined) return [];
    const delivery = profileDelivery(selected.application, {
      enabledAdapters,
      enabledExtensions: state.data.enabledExtensions,
      projects: state.data.projects,
      home,
    });
    return delivery.incomplete === true
      ? [
          {
            code: "profile-delivery-incomplete",
            subject: { namespace: selected.namespace, issues: delivery.issues },
          },
        ]
      : [];
  });
  const userLinks = userLinksOf(state, catalog, layers);
  const plannedResolutions = namespaceResolutions.filter(
    (entry) => blocked.has(choiceNamespaceIdentity(entry.namespace)) === false,
  );
  // The generated skills are written from every enabled adapter, as a full sync writes them: they
  // are shared, so `--adapter` and `--no-adapters` limit only which of their links the plan makes.
  const everyGeneratedSkill = yield* generatedSkillsFor({
    adapters: yield* resolveEffectiveAdapters(state.data.enabledAdapters),
    catalog,
    state,
    layers,
    userLinks,
    sources: yield* snapshot.sourceInspections,
    selections: plannedResolutions,
    stateDirectory: yield* resolveStateDirectory(stateOptions),
    home,
    userTarget: targets.find((target) => target._tag === "user")?.canonicalPath,
    ...(options.linkingBuiltins === undefined ? {} : { linkingBuiltins: options.linkingBuiltins }),
  });
  // A sync of one source rewrites and links the generated skills of a namespace that has a skill
  // written from that source or still holds a link of it or of its guidance skill, a docs mount and
  // an owed removal included, and leaves every other namespace's as it is. It keeps all of a
  // namespace's generated skills together: the planner removes a generated link it is not given.
  const touched = new Set(
    sourceRegistrationId === undefined
      ? []
      : [
          ...everyGeneratedSkill.skills.flatMap((skill) =>
            skill.sources.includes(sourceRegistrationId) ? [skill.namespace] : [],
          ),
          ...linksOfSource(state, sourceRegistrationId).map((link) =>
            managedLinkTargetNamespace(link.target),
          ),
        ].map(choiceNamespaceIdentity),
  );
  const generatedSkills =
    sourceRegistrationId === undefined
      ? everyGeneratedSkill
      : plannedIn(everyGeneratedSkill, (namespace) =>
          touched.has(choiceNamespaceIdentity(namespace)),
        );
  const planned = yield* planReconciliation({
    ...plannerInputCore({
      adapters: enabledAdapters,
      catalog,
      enabledAdapters: state.data.enabledAdapters,
      resolutions: withGeneratedSkills(plannedResolutions, generatedSkills),
      targets,
      hookProjects: state.data.projects,
    }),
    managedLinks: plannedManagedLinks(state, catalog),
    userLinks,
    ...(sourceRegistrationId === undefined ? {} : { sourceRegistrationId }),
  });
  const plan = withCollisionReasons(planned, selectedNamespaces);
  // Without an explicit `--adapter` or `--no-adapters`, an empty enabled list delivers nothing
  // that the selection asks for, or that it asks for of the one source a sync names.
  const deliversNothing =
    options.adapterOverride === undefined &&
    enabledAdapters.length === 0 &&
    namespaceResolutions.some(({ resolution }) =>
      selectedDependencyAddresses(resolution).some(
        (address) =>
          sourceRegistrationId === undefined ||
          address.sourceRegistrationId === sourceRegistrationId,
      ),
    );

  const projectNames = [
    ...new Set(
      selection.targets.flatMap((target) =>
        target._tag === "project-root" ? [target.projectName] : [],
      ),
    ),
  ];

  const causes: ReadonlyArray<PartialCause> = [
    ...fixedIssues,
    ...deliveryCauses,
    ...layerCauses(selectedNamespaces.flatMap(({ namespace }) => layersIn(layers, namespace))),
    ...catalogCauses(catalog.quarantined.map(quarantineIssue)),
    ...sourceCauses(catalog.unhealthySources),
    ...selectionRootCauses(selection),
    ...(deliversNothing ? [noAdaptersCause] : []),
    ...reconciliationPlanCauses(plan),
    ...userLinkedExcludes(
      userLinks,
      allChoices(state).filter(
        (choice) =>
          choice.namespace._tag === "project" &&
          projectNames.includes(choice.namespace.projectName),
      ),
    ).map((subject): PartialCause => ({ code: "project-exclude-linked-for-user", subject })),
  ];
  return {
    causes:
      sourceRegistrationId === undefined
        ? causes
        : causes.filter((cause) => concernsSource(cause, sourceRegistrationId)),
    overrides: selectedNamespaces
      .flatMap(({ selection: decided }) => layerOverrides(decided))
      .filter(
        ({ address }) =>
          sourceRegistrationId === undefined ||
          address.sourceRegistrationId === sourceRegistrationId,
      ),
    plan,
    projectNames,
    selection: selectionEcho(selection),
    ...(sourceRegistrationId === undefined ? {} : { sourceRegistrationId }),
    generatedSkills,
    warnings: selectionWarnings(
      state,
      catalog,
      userLinks,
      plannedResolutions.flatMap(({ namespace, resolution }) =>
        namespace._tag === "project"
          ? [
              {
                projectName: namespace.projectName,
                selected: selectedDependencyAddresses(resolution).filter(isLinkableAddress),
              },
            ]
          : [],
      ),
      options.selector._tag === "user",
      sourceRegistrationId,
    ),
  } satisfies PreparedReconciliation;
});
