import { Effect, Path } from "effect";
import type { SourceCheckReport } from "../../domain/sources/source-check.ts";
import type { SourceDeclaration } from "../../domain/sources/source-schema.ts";
import type { DeclaredSourceInspection } from "../../domain/sources/source-inspection.ts";
import { emptyState, type State } from "../../domain/state/state-schema.ts";
import {
  resolveStateDirectory,
  stateAutoInitializes,
  type StateOptions,
} from "../../services/state-store.ts";
import { projectRegistrationNext } from "../projects/checkout.ts";
import {
  applySyncPlan,
  planSync,
  type SyncApplication,
  type SyncPlan,
} from "../reconciliation/sync-command.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";
import {
  makeCommandSnapshot,
  readInvocationSnapshot,
  stagedCommandSnapshot,
  type CommandSnapshot,
} from "../snapshot/command-snapshot.ts";
import { sourceQualifier } from "../sources/resource-reference.ts";
import { checkSource } from "../sources/source-check.ts";
import {
  planSourceScaffold,
  refuseScaffoldInsideSources,
  scaffoldLoadsNothing,
  type SourceAddRequestError,
  type SourceConfig,
  writeSourceScaffold,
} from "../sources/source-scaffold.ts";
import {
  planSourceRegistration,
  prospectiveSourceLabel,
  registerSource,
  registrationHolding,
  resolveSourceLabels,
  Source,
  type SourceMutationResult,
  type SourceRegistrationPlanSchema,
} from "../sources/source.ts";

/** The tack.yaml `source add --config` plans for a source without one, with its declaration. */
type ScaffoldPlan = NonNullable<Effect.Success<ReturnType<typeof planSourceScaffold>>>;

/** The state an `--apply` initializes: the default state directory and the agents it enables. */
export type PlannedInitialization = {
  readonly stateDirectory: string;
  readonly enabledAdapters: ReadonlyArray<string>;
};

/**
 * What `source add` did or would do:
 * - `registration-preview`: a source that has its tack.yaml, previewed.
 * - `scaffold-preview`: the tack.yaml a config declares, previewed. `loadsNothing` is why it would
 *   never be written, and then nothing is delivered either.
 * - `registered`: the source registered, after writing the tack.yaml its config declared, if any,
 *   then delivered. `projectToRegister` is the project to register next, if any.
 *
 * A preview's `initialization` is the state its `--apply` would create, absent when it creates none.
 * Its `delivery` is the sync its `--apply` runs after registering: the source's links and docs
 * mounts in every project and for the user, and no other source's.
 */
type SourceAddition =
  | {
      readonly _tag: "registration-preview";
      readonly plan: Omit<typeof SourceRegistrationPlanSchema.Type, "delivery" | "registrationId">;
      readonly initialization: PlannedInitialization | undefined;
      readonly delivery: StagedDelivery;
    }
  | ({ readonly _tag: "scaffold-preview"; readonly plan: ScaffoldPlan } & (
      | {
          readonly loadsNothing: SourceAddRequestError;
          readonly initialization: undefined;
          readonly delivery: undefined;
        }
      | {
          readonly loadsNothing: undefined;
          readonly initialization: PlannedInitialization | undefined;
          readonly delivery: StagedDelivery;
        }
    ))
  | {
      readonly _tag: "registered";
      readonly source: SourceMutationResult & {
        readonly name: string;
        readonly inspection: SourceCheckReport;
        readonly scaffolded?: string;
      };
      readonly scaffold: ScaffoldPlan | undefined;
      readonly delivery: { readonly plan: SyncPlan; readonly applied: SyncApplication };
      readonly projectToRegister: ReadonlyArray<string> | undefined;
    };

/** A preview's delivery, and the registration ID it names the source by. */
type StagedDelivery = { readonly plan: SyncPlan; readonly registrationId: string };

/**
 * The sync that delivers one source: its links and docs mounts in every project and for the user,
 * as `sync --all --source` plans them, and no other source's.
 */
const deliveryOf = (cwd: string, sourceRegistrationId: string) => ({
  apply: false,
  cwd,
  includeOptional: false,
  noDocs: false,
  selector: { _tag: "all" } as const,
  source: sourceRegistrationId,
});

/**
 * Plans the delivery of a source that is not registered yet, or whose `tack.yaml` is not written
 * yet, against `base` with the source staged in it: the registration it has, or one with a
 * provisional ID, and the declaration it has or would have.
 */
const planStagedDelivery = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  base: CommandSnapshot,
  source: { readonly canonicalPath: string; readonly declaration: SourceDeclaration },
) {
  const existing = yield* registrationHolding(base.state, source.canonicalPath);
  const registration = existing ?? {
    id: yield* (yield* Source).nextRegistrationId,
    canonicalPath: source.canonicalPath,
  };
  const state =
    existing === undefined
      ? {
          ...base.state,
          data: { ...base.state.data, sources: [...base.state.data.sources, registration] },
        }
      : base.state;
  const staged = {
    status: "healthy",
    declaration: source.declaration,
    registration,
  } satisfies DeclaredSourceInspection;
  // A registered source takes the declaration it has or would have.
  const inspections = resolveSourceLabels([
    ...(yield* base.sourceInspections).map((inspection) =>
      inspection.registration.id === registration.id ? staged : inspection,
    ),
    ...(existing === undefined ? [staged] : []),
  ]);
  return {
    plan: yield* planSync(
      stateOptions,
      deliveryOf((yield* Path.Path).resolve("."), registration.id),
      yield* stagedCommandSnapshot(state, inspections),
    ),
    registrationId: registration.id,
  } satisfies StagedDelivery;
});

/** The state a preview's `--apply` would initialize, as plain registration does. */
const plannedInitialization = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const stateDirectory = yield* resolveStateDirectory(stateOptions);
  const enabledAdapters =
    stateOptions.initialAdapters === undefined ? [] : [...(yield* stateOptions.initialAdapters)];
  return { stateDirectory, enabledAdapters } satisfies PlannedInitialization;
});

/**
 * What a preview reads: the snapshot of the state, or, with no state yet, of the empty state its
 * `--apply` initializes with the agents it would enable. `initialization` is that state, absent when
 * the state exists or would not be initialized.
 */
const previewBase = Effect.fnUntraced(function* (stateOptions: StateOptions) {
  const current = yield* readInvocationSnapshot(stateOptions).pipe(
    Effect.map((snapshot) => ({ snapshot, stateExists: true })),
    Effect.catchTag("StateNotInitializedError", () =>
      Effect.succeed({ snapshot: undefined, stateExists: false }),
    ),
  );
  if (current.snapshot !== undefined)
    return { snapshot: current.snapshot, initialization: undefined, stateExists: true };
  const initializes = stateAutoInitializes(stateOptions);
  const initialization = initializes ? yield* plannedInitialization(stateOptions) : undefined;
  const enabledAdapters =
    initializes && stateOptions.initialAdapters !== undefined
      ? [...(yield* stateOptions.initialAdapters)]
      : [];
  const state = emptyState();
  const snapshot = yield* makeCommandSnapshot({
    ...state,
    data: { ...state.data, enabledAdapters },
  } satisfies State);
  return { snapshot, initialization, stateExists: false };
});

/**
 * Places a planned declaration among the registered sources: refuses one that a registered source
 * reaches, and names the source by the label it would take beside them.
 */
const placeScaffold = Effect.fnUntraced(function* (
  base: Effect.Success<ReturnType<typeof previewBase>>,
  scaffold: ScaffoldPlan,
) {
  const found = base.stateExists ? yield* base.snapshot.sourceInspections : [];
  yield* refuseScaffoldInsideSources(scaffold.sourcePath, found);
  const name = prospectiveSourceLabel(found, {
    canonicalPath: scaffold.sourcePath,
    declaration: scaffold.declaration,
  });
  return name === undefined ? scaffold : { ...scaffold, name };
});

/**
 * Previews registering a source that has its tack.yaml: the name it would take, whether it is
 * registered already, its check, the state its `--apply` would initialize, and the delivery its
 * `--apply` runs. It writes nothing.
 */
const previewRegistration = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  sourcePath: string,
) {
  const base = yield* previewBase(stateOptions);
  const { source, existing } = yield* planSourceRegistration(base.snapshot.state, sourcePath);
  const inspection = yield* checkSource(source.canonicalPath);
  // Without state no source is registered, so the name it would take clashes with none.
  const known = base.stateExists ? yield* base.snapshot.sourceInspections : [];
  const name =
    existing === undefined
      ? prospectiveSourceLabel(known, source)
      : sourceQualifier({ sources: known }, existing.id);
  return {
    _tag: "registration-preview",
    plan: {
      kind: "source-registration-plan",
      sourcePath: source.canonicalPath,
      ...(name === undefined ? {} : { name }),
      alreadyRegistered: existing !== undefined,
      inspection,
    },
    initialization: base.initialization,
    delivery: yield* planStagedDelivery(stateOptions, base.snapshot, source),
  } satisfies SourceAddition;
});

/**
 * Previews registering a source, and registers it with `apply`, then delivers it: its links and
 * docs mounts in every project and for the user, and no other source's. A source that has its
 * tack.yaml previews its check; for a folder without one, the preview shows the tack.yaml its
 * config declares, and `apply` writes it before registering. Either preview shows the delivery.
 * A config that does not validate fails with each of its issues. A tack.yaml that a registered
 * source's declaration reaches is refused before either. A declaration in which every entry has a
 * problem and finds no resource is never written.
 */
export const addSource = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  request: {
    readonly sourcePath: string;
    readonly apply: boolean;
    readonly config: SourceConfig | undefined;
  },
) {
  const scaffold = yield* planSourceScaffold(request.sourcePath, request.config);
  if (scaffold === undefined && request.apply === false)
    return yield* previewRegistration(stateOptions, request.sourcePath);
  const base = scaffold === undefined ? undefined : yield* previewBase(stateOptions);
  const plan =
    scaffold === undefined || base === undefined ? undefined : yield* placeScaffold(base, scaffold);
  // A declaration that would load nothing previews as partial and never applies.
  const loadsNothing = plan === undefined ? undefined : scaffoldLoadsNothing(plan);
  if (plan !== undefined && base !== undefined && request.apply === false)
    return loadsNothing === undefined
      ? ({
          _tag: "scaffold-preview",
          plan,
          loadsNothing,
          initialization: base.initialization,
          delivery: yield* planStagedDelivery(stateOptions, base.snapshot, {
            canonicalPath: plan.sourcePath,
            declaration: plan.declaration,
          }),
        } satisfies SourceAddition)
      : ({
          _tag: "scaffold-preview",
          plan,
          loadsNothing,
          initialization: undefined,
          delivery: undefined,
        } satisfies SourceAddition);
  if (loadsNothing !== undefined) return yield* loadsNothing;
  if (plan !== undefined) {
    // State that cannot be read refuses before the tack.yaml is written; absent default state is
    // initialized by the registration.
    if (base?.stateExists === false && stateAutoInitializes(stateOptions) === false)
      yield* readInvocationSnapshot(stateOptions);
    yield* writeSourceScaffold(plan);
  }
  const registered = yield* registerSource(stateOptions, { sourcePath: request.sourcePath });
  const inspection = yield* checkSource(registered.registration.canonicalPath);
  const cwd = (yield* Path.Path).resolve(".");
  // Planned again under the writer from the registered state, as `sync --apply` replans.
  const delivery = yield* withCommandWriter(stateOptions, (writer, snapshot) =>
    Effect.gen(function* () {
      const deliveryPlan = yield* planSync(
        stateOptions,
        deliveryOf(cwd, registered.registration.id),
        snapshot,
      );
      return { plan: deliveryPlan, applied: yield* applySyncPlan(writer, deliveryPlan) };
    }),
  );
  const snapshot = yield* readInvocationSnapshot(stateOptions);
  const name = sourceQualifier(
    { sources: yield* snapshot.sourceInspections },
    registered.registration.id,
  );
  return {
    _tag: "registered",
    source: {
      ...registered,
      name,
      inspection,
      ...(plan === undefined ? {} : { scaffolded: plan.declarationPath }),
    },
    scaffold: plan,
    delivery,
    projectToRegister: yield* projectRegistrationNext(snapshot.state, cwd),
  } satisfies SourceAddition;
});
