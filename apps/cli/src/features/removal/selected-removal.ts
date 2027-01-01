import { Effect, Schema } from "effect";

import {
  managedLinkTargetIdentity,
  type ManagedLinkTarget,
} from "../../domain/links/managed-link-schema.ts";
import { sortAndDedupeBy } from "../../domain/identity/ordering.ts";
import {
  selectionEcho,
  selectTargets,
  type ManagedTarget,
  type SelectionEcho,
} from "../projects/project.ts";
import {
  projectLifecycle,
  type ResolvedSelector,
  type Selector,
} from "../../domain/projects/project-schema.ts";
import { runManagedRemoval, type RemovalExecution } from "./removal.ts";
import { applyRemovalWithWriter, planWithFreedFiles } from "./removal-apply.ts";
import { planRemoval } from "./removal-plan.ts";
import {
  RemovalPlanSchema,
  type RemovalPlan,
  type RemovalRequest,
} from "../../domain/reconciliation/removal-schema.ts";
import { ReconciliationSelectionSchema } from "../../domain/reconciliation/reconciliation-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { previewOrApply } from "../writer/recovered-writer.ts";
import { unsyncedReasonOf } from "../../domain/state/state-intent.ts";
import { CanonicalPathSchema } from "../../domain/identity/identity-schema.ts";
import { unlinkedGeneratedFolders } from "../reconciliation/generated-skills.ts";

/** Invocation-scoped inputs for cleaning or retrying managed links on selected targets. */
export type SelectedRemovalOptions = {
  readonly apply?: boolean;
  readonly cwd: string;
  readonly selector: Selector;
};

/** Invocation-scoped inputs for retrying pending cleanup obligations. */
export type RetryPendingRemovalOptions = SelectedRemovalOptions;

/** Invocation-scoped inputs for cleaning managed links from selected targets. */
export type CleanOptions = SelectedRemovalOptions;

/** Invocation-scoped reset inputs. Reset intentionally has no target selector. */
export type ResetOptions = {
  readonly apply?: boolean;
};

const removalTarget = (target: ManagedTarget): ManagedLinkTarget => {
  if (target._tag === "project-root" || target._tag === "user") return target;
  return target.pending._tag === "project"
    ? {
        _tag: "project-root",
        canonicalPath: target.pending.canonicalPath,
        projectName: target.pending.projectName,
      }
    : { _tag: "user", canonicalPath: target.pending.canonicalPath };
};

/** The roots handed off in the projects a selector spans, whether or not a link there owes a removal. */
const handedOffTargets = (
  state: State,
  selector: ResolvedSelector,
): ReadonlyArray<ManagedLinkTarget> =>
  state.data.projects.flatMap((project) =>
    selector._tag === "all" ||
    (selector._tag === "project" && selector.projectName === project.name)
      ? project.removingRoots.map((canonicalPath) => ({
          _tag: "project-root" as const,
          canonicalPath,
          projectName: project.name,
        }))
      : [],
  );

/**
 * The roots that settings entry records name and no registered project holds any more, such as those
 * of a removed project, which no selection of registered targets reaches. A clean covers the ones its
 * selector spans, so it takes out the hook entries that still run there.
 */
const orphanedSettingsEntryTargets = (
  state: State,
  selector: ResolvedSelector,
): ReadonlyArray<ManagedLinkTarget> =>
  (state.data.settingsEntries ?? []).flatMap((record) => {
    const { target } = record;
    return target._tag === "project-root" &&
      (selector._tag === "all" ||
        (selector._tag === "project" && selector.projectName === target.projectName)) &&
      unsyncedReasonOf(state.data, record) === "root-unregistered"
      ? [target]
      : [];
  });

type SelectedRequest = { readonly request: RemovalRequest; readonly selection: SelectionEcho };

const selectedRequest = Effect.fnUntraced(function* (
  state: State,
  stateOptions: StateOptions,
  mode: "clean" | "retry",
  options: SelectedRemovalOptions,
) {
  const selection = yield* selectTargets(state, stateOptions, {
    cwd: options.cwd,
    selector: options.selector,
  });
  const echo = selectionEcho(selection);
  const selector = selection.resolved;
  if (mode === "retry" && selector._tag === "all") {
    return {
      request: { scope: { _tag: "maintenance" } },
      selection: echo,
    } satisfies SelectedRequest;
  }
  if (mode === "retry" && selector._tag === "project") {
    const selectedProject = state.data.projects.find(
      (project) => project.name === selector.projectName,
    );
    // A project that only lost its last root to a refresh settles root by root: it also owes the
    // hook entries there, which a project the operator asked to remove leaves.
    if (
      selectedProject?.removalIntent === "project" &&
      projectLifecycle(selectedProject) === "removing"
    ) {
      return {
        request: { scope: { _tag: "project", projectName: selector.projectName } },
        selection: echo,
      } satisfies SelectedRequest;
    }
  }
  const targets = sortAndDedupeBy(
    [
      ...selection.targets.map((target) => removalTarget(target)),
      ...handedOffTargets(state, selector),
      ...(mode === "clean" ? orphanedSettingsEntryTargets(state, selector) : []),
    ],
    managedLinkTargetIdentity,
  );
  return {
    request:
      mode === "retry"
        ? { scope: { _tag: "retry-targets", targets } }
        : { cause: "clean", scope: { _tag: "selected-targets", targets } },
    selection: echo,
  } satisfies SelectedRequest;
});

/**
 * The plan payload of `state clean`, with or without `--pending`, and of `state reset`: the removal
 * plan, with the selection echo a clean adds. A reset selects no targets, so it has none.
 */
export const SelectedRemovalPlanSchema = RemovalPlanSchema.mapFields(
  (fields) => ({
    ...fields,
    selection: Schema.optionalKey(ReconciliationSelectionSchema),
    /**
     * The folders of the skills Tack generated that a clean removes with their last link; absent
     * when there is none, and from a reset, which deletes every one with the state.
     */
    generatedFolders: Schema.optionalKey(Schema.Array(CanonicalPathSchema)),
  }),
  // The plan's checks read only the removal fields, which the echo leaves as they are.
  { unsafePreserveChecks: true },
);

/** A selected removal and the plan it produced, with the selection it was built for. */
export type SelectedRemovalExecution = RemovalExecution & {
  readonly plan: RemovalPlan & {
    readonly selection: SelectionEcho;
    readonly generatedFolders?: ReadonlyArray<string>;
  };
  /** The state document the removal was planned from. */
  readonly state: State;
};

/**
 * The folders of the skills Tack generated that `plan` removes with their last link: those its
 * removals and retirements leave no link record pointing at, as applying it prunes them. A blocked
 * link keeps its record, and so its folder.
 */
const generatedFoldersOf = (plan: RemovalPlan, state: State) => {
  const removed = new Set(
    plan.actions.flatMap((action) => (action._tag === "blocked" ? [] : [action.destinationPath])),
  );
  const folders = unlinkedGeneratedFolders(
    state.data.links,
    state.data.links.filter((record) => removed.has(record.destinationPath) === false),
  );
  return folders.length === 0 ? {} : { generatedFolders: folders };
};

const runSelectedRemoval = (
  stateOptions: StateOptions,
  mode: "clean" | "retry",
  options: SelectedRemovalOptions,
) =>
  previewOrApply(stateOptions, {
    apply: options.apply ?? false,
    plan: ({ state }) =>
      selectedRequest(state, stateOptions, mode, options).pipe(
        Effect.flatMap(({ request, selection }) =>
          planRemoval(state, request).pipe(
            // A retry finishes what a project remove, a reset or a bundle apply could not, so it
            // removes the bundle revisions and the reader caches it frees, and the state a reset
            // left, as they do.
            Effect.flatMap((plan) =>
              mode === "retry"
                ? planWithFreedFiles(stateOptions, state, plan)
                : Effect.succeed(plan),
            ),
            Effect.map((plan) => ({ plan, selection, state })),
          ),
        ),
      ),
    applyPlan: (writer, prepared) => applyRemovalWithWriter(writer, prepared.plan),
  }).pipe(
    Effect.map(({ applied, plan }): SelectedRemovalExecution => ({
      ...(applied === undefined ? {} : { applied }),
      plan: {
        ...plan.plan,
        selection: plan.selection,
        ...generatedFoldersOf(plan.plan, plan.state),
      },
      state: plan.state,
    })),
  );

/** Plans a clean by default, or removes exact verified links when apply is true. */
export const cleanManagedLinks = Effect.fn("removal.cleanManagedLinks")(function* (
  stateOptions: StateOptions,
  options: CleanOptions,
) {
  return yield* runSelectedRemoval(stateOptions, "clean", options);
});

/** Plans a scoped retry by default, or applies only retained pending obligations. */
export const retrySelectedPendingRemovals = Effect.fn("removal.retrySelectedPendingRemovals")(
  function* (stateOptions: StateOptions, options: RetryPendingRemovalOptions) {
    return yield* runSelectedRemoval(stateOptions, "retry", options);
  },
);

/** Plans a full reset by default, or applies it and deletes state after cleanup settles. */
export const resetTack = Effect.fn("removal.resetTack")(function* (
  stateOptions: StateOptions,
  options: ResetOptions = {},
) {
  return yield* runManagedRemoval(
    stateOptions,
    { cause: "reset", scope: { _tag: "reset" } },
    options.apply ?? false,
  );
});
