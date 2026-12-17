import { Effect, Path } from "effect";
import type { SourceCheckReport } from "../../domain/sources/source-check.ts";
import type { SourceDeclaration, SourceRegistration } from "../../domain/sources/source-schema.ts";
import { stateAutoInitializes, type StateOptions } from "../../services/state-store.ts";
import { projectRegistrationNext } from "../projects/checkout.ts";
import {
  applySyncPlan,
  planSync,
  type SyncApplication,
  type SyncPlan,
} from "../reconciliation/sync-command.ts";
import { withCommandWriter } from "../writer/recovered-writer.ts";
import {
  readInvocationSnapshot,
  stagedCommandSnapshot,
  type CommandSnapshot,
} from "../snapshot/command-snapshot.ts";
import { previewBase, type PlannedInitialization } from "./preview-base.ts";
import { sourceQualifier } from "../../domain/references/resource-reference.ts";
import { checkSource } from "../sources/source-check.ts";
import { refuseTakenGeneratedNames, refuseTakenNames } from "../sources/catalog.ts";
import {
  planSourceScaffold,
  refuseScaffoldInsideSources,
  scaffoldLoadsNothing,
  SourceAddRequestError,
  type SourceConfig,
  writeSourceScaffold,
} from "../sources/source-scaffold.ts";
import {
  planSourceRegistration,
  refuseSharedLabel,
  registerSource,
  registrationHolding,
  stageSourceLabels,
  Source,
  type SourceMutationResult,
  type SourceRegistrationPlanSchema,
} from "../sources/source.ts";

/** The tack.yaml `source add --config` plans for a source without one, with its declaration. */
type ScaffoldPlan = NonNullable<Effect.Success<ReturnType<typeof planSourceScaffold>>>;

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
  selector: { _tag: "all" } as const,
  source: sourceRegistrationId,
});

/** A source being added or relocated: its folder and the declaration it has or would have. */
type AddedSource = { readonly canonicalPath: string; readonly declaration: SourceDeclaration };

/**
 * The snapshot of `base` with a source staged in it: the registration it has, `moved` to its
 * folder for a relocation, or one with a provisional ID, and the declaration it has or would have.
 * Its catalog is the one the state would hold once the source is registered or relocated. `kept`
 * says the source keeps the registration it has at its folder, as when it is added again.
 */
const stageSource = Effect.fnUntraced(function* (
  base: CommandSnapshot,
  source: AddedSource,
  moved?: SourceRegistration,
) {
  const existing = moved ?? (yield* registrationHolding(base.state, source.canonicalPath));
  const registration: SourceRegistration =
    existing === undefined
      ? { id: yield* (yield* Source).nextRegistrationId, canonicalPath: source.canonicalPath }
      : { ...existing, canonicalPath: source.canonicalPath };
  const { sources } = base.state.data;
  const state = {
    ...base.state,
    data: {
      ...base.state.data,
      sources:
        existing === undefined
          ? [...sources, registration]
          : sources.map((other) => (other.id === registration.id ? registration : other)),
    },
  };
  const { inspections, staged } = stageSourceLabels(yield* base.sourceInspections, [
    { ...source, registrationId: registration.id },
  ]);
  return {
    snapshot: yield* stagedCommandSnapshot(state, inspections),
    registrationId: registration.id,
    staged,
    kept: existing?.canonicalPath === source.canonicalPath,
  };
});

/**
 * Stages a source being added or relocated in `base` and refuses it, before anything is written,
 * when it breaks a rule of names: its label is one another source declares, the built-in ones
 * included; a skill anywhere in the state it would make takes the name of a skill Tack generates;
 * or one of its skills or agents takes a name another of its kind holds, in another source or in
 * its own. A source added again at its own folder keeps what it has, as a sync reports it: only
 * the generated names, which every command refuses, apply to it. A registered source's skill that
 * takes the name of the staged source's guidance skill names renaming the staged source as a fix
 * too. `moved` is the registration a relocation moves to the source's folder.
 */
export const stageNamedSource = Effect.fnUntraced(function* (
  base: CommandSnapshot,
  source: AddedSource,
  moved?: SourceRegistration,
) {
  const staged = yield* stageSource(base, source, moved);
  if (staged.kept === false) yield* Effect.forEach(staged.staged, (one) => refuseSharedLabel(one));
  const catalog = yield* staged.snapshot.catalog;
  const [guided] = staged.staged.flatMap((one) => (one.guided === undefined ? [] : [one.guided]));
  yield* refuseTakenGeneratedNames(catalog, guided);
  if (staged.kept === false) yield* refuseTakenNames(catalog, (id) => id === staged.registrationId);
  return staged;
});

/**
 * Plans the delivery of a staged source that is not registered yet, or whose `tack.yaml` is not
 * written yet, against the state with the source in it.
 */
const planStagedDelivery = Effect.fnUntraced(function* (
  stateOptions: StateOptions,
  staged: Effect.Success<ReturnType<typeof stageSource>>,
) {
  return {
    plan: yield* planSync(
      stateOptions,
      deliveryOf((yield* Path.Path).resolve("."), staged.registrationId),
      staged.snapshot,
    ),
    registrationId: staged.registrationId,
  } satisfies StagedDelivery;
});

/**
 * Places a planned declaration among the registered sources: refuses one that a registered source
 * reaches or that breaks a rule of names, and names the source by the label it would take beside
 * them. Returns the plan and the source staged in the state.
 */
const placeScaffold = Effect.fnUntraced(function* (
  base: Effect.Success<ReturnType<typeof previewBase>>,
  scaffold: ScaffoldPlan,
) {
  yield* refuseScaffoldInsideSources(scaffold.sourcePath, yield* base.snapshot.sourceInspections);
  const source = { canonicalPath: scaffold.sourcePath, declaration: scaffold.declaration };
  const staged = yield* stageNamedSource(base.snapshot, source);
  // No source present declares its name, so it takes it.
  return { plan: { ...scaffold, name: source.declaration.name }, staged };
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
  // Without state, the built-in sources are present still.
  const known = yield* base.snapshot.sourceInspections;
  const staged = yield* stageNamedSource(base.snapshot, source);
  const inspection = yield* checkSource(source.canonicalPath, known);
  // A source not registered yet takes its declared name, which no source present declares.
  const name =
    existing === undefined
      ? source.declaration.name
      : sourceQualifier({ sources: known }, existing.id);
  return {
    _tag: "registration-preview",
    plan: {
      kind: "source-registration-plan",
      sourcePath: source.canonicalPath,
      name,
      alreadyRegistered: existing !== undefined,
      inspection,
    },
    initialization: base.initialization,
    delivery: yield* planStagedDelivery(stateOptions, staged),
  } satisfies SourceAddition;
});

/**
 * Previews registering a source, and registers it with `apply`, then delivers it: its links and
 * docs mounts in every project and for the user, and no other source's. A source that has its
 * tack.yaml previews its check; for a folder without one, the preview shows the tack.yaml its
 * config declares, and `apply` writes it before registering. Either preview shows the delivery.
 * A config that does not validate fails with each of its issues. A tack.yaml that a registered
 * source's declaration reaches, and a source that breaks a rule of names, are refused before
 * either. A declaration in which every entry has a problem and finds no resource is never written.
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
  const placed =
    scaffold === undefined || base === undefined ? undefined : yield* placeScaffold(base, scaffold);
  // A declaration that would load nothing previews as partial and never applies.
  const loadsNothing = placed === undefined ? undefined : scaffoldLoadsNothing(placed.plan);
  if (placed !== undefined && base !== undefined && request.apply === false)
    return loadsNothing === undefined
      ? ({
          _tag: "scaffold-preview",
          plan: placed.plan,
          loadsNothing,
          initialization: base.initialization,
          delivery: yield* planStagedDelivery(stateOptions, placed.staged),
        } satisfies SourceAddition)
      : ({
          _tag: "scaffold-preview",
          plan: placed.plan,
          loadsNothing,
          initialization: undefined,
          delivery: undefined,
        } satisfies SourceAddition);
  if (loadsNothing !== undefined) return yield* loadsNothing;
  const plan = placed === undefined ? undefined : placed.plan;
  if (plan === undefined) {
    const current = yield* previewBase(stateOptions);
    const { source } = yield* planSourceRegistration(current.snapshot.state, request.sourcePath);
    yield* stageNamedSource(current.snapshot, source);
  } else {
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
