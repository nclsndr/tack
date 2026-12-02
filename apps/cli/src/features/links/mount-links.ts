import { Effect, FileSystem, Path } from "effect";
import { Destination, observeDestination } from "../../services/destination.ts";
import { classifyDestination, deliveryKindOf, isOwnedClaim } from "./link-delivery.ts";
import {
  concludeResult,
  concludeSettled,
  concludeUnchanged,
  conclude,
  createLink,
  isBlocked,
  preparedBatchOf,
  removeLink,
  describeCreate,
  describeRemove,
  runPreparedBatch,
  type LinkFailure,
  type LinkFailureCode,
  type LinkIntent,
  type LinkLedger,
} from "./link-engine.ts";
import type { JournalEntry } from "../../domain/state/state-schema.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import {
  docsLink,
  docsRelativeTarget,
  reportDocsManagedLink,
  storedDocsManagedLink,
  type DocsIssue,
  type DocsManagedLink,
  type DocsLinkAction,
  type DocsLinkApplication,
  type DocsLinkOutcome,
  type DocsRemovalAction,
  type ReportedDocsManagedLink,
} from "../../domain/docs/docs-schema.ts";

/**
 * The core's mount planner. An extension's sync contribution says which mounts each project wants;
 * this module plans them against the recorded mounts, prepares them in the one journal, applies
 * them and removes them, with the proofs of the mount delivery kind. It knows no extension.
 */

/** Reports why a planned link's parents are unsafe, or undefined when they are ordinary directories. */
const planParentConflict = (evidence: DocsManagedLink) => {
  const link = docsLink(evidence);
  return deliveryKindOf(link)
    .parents(link, false)
    .pipe(
      Effect.map((verdict) =>
        verdict._tag === "unsafe" ? { code: verdict.code, message: verdict.message } : undefined,
      ),
    );
};

/**
 * Decides the removal of one recorded mount the way apply decides it, through the mount delivery
 * kind: unsafe parents, or a destination that is no longer Tack's link, is a conflict; a link Tack
 * owns, or nothing at all, is a removal.
 */
export const planMountRemoval = Effect.fnUntraced(function* (
  evidence: DocsManagedLink,
): Effect.fn.Return<DocsRemovalAction, never, Destination | FileSystem.FileSystem | Path.Path> {
  const unsafe = yield* planParentConflict(evidence);
  const observed = yield* observeDestination(evidence.destinationPath);
  const claim = yield* classifyDestination(observed, docsLink(evidence));
  const reported = reportDocsManagedLink(evidence);
  if (unsafe !== undefined) return { action: "conflict", evidence: reported, ...unsafe };
  return claim === "absent" || isOwnedClaim(claim)
    ? { action: "remove", evidence: reported }
    : {
        action: "conflict",
        evidence: reported,
        code: "docs-destination-modified",
        message: "The recorded destination was changed; ownership does not authorize removing it.",
      };
});

/** What a sync contribution wants mounted, and what it keeps although it cannot be planned. */
export type WantedMounts = {
  /** Every mount the contribution wants, one per resource and project root. */
  readonly desired: ReadonlyArray<DocsManagedLink>;
  /** The recorded mounts the plan covers: any of them it no longer wants is removed. */
  readonly owned: ReadonlyArray<DocsManagedLink>;
  /** Whether a recorded mount is retained although it is not wanted, such as an unavailable one. */
  readonly retained: (evidence: DocsManagedLink) => boolean;
};

/**
 * Plans the actions that bring the recorded mounts to the wanted ones: a removal for each recorded
 * mount no longer wanted, then a keep, a create or a conflict for each wanted mount.
 */
export const planMountActions = Effect.fnUntraced(function* ({
  desired,
  owned,
  retained,
}: WantedMounts) {
  const actions: DocsLinkAction[] = [];
  for (const evidence of owned) {
    const wanted = desired.find(
      (entry) =>
        entry.destinationPath === evidence.destinationPath &&
        entry.sourceDirectoryPath === evidence.sourceDirectoryPath,
    );
    if (wanted !== undefined || retained(evidence)) continue;
    actions.push(yield* planMountRemoval(evidence));
  }
  for (const evidence of desired) {
    const prior = owned.find((entry) => entry.destinationPath === evidence.destinationPath);
    const unsafe = yield* planParentConflict(evidence);
    const observed = yield* observeDestination(evidence.destinationPath);
    const claim = yield* classifyDestination(observed, docsLink(evidence));
    const replacing =
      prior !== undefined &&
      actions.some(
        (action) =>
          action.action === "remove" &&
          action.evidence.destinationPath === evidence.destinationPath,
      );
    actions.push(
      unsafe !== undefined
        ? { action: "conflict", evidence: reportDocsManagedLink(evidence), ...unsafe }
        : prior !== undefined &&
            prior.sourceDirectoryPath === evidence.sourceDirectoryPath &&
            isOwnedClaim(claim)
          ? { action: "keep", evidence: reportDocsManagedLink(evidence) }
          : claim === "absent" || replacing === true
            ? { action: "create", evidence: reportDocsManagedLink(evidence) }
            : {
                action: "conflict",
                evidence: reportDocsManagedLink(evidence),
                code: "docs-destination-occupied",
                message:
                  "Existing entries are not adopted or overwritten. Move the conflicting entry, then reconcile again.",
              },
    );
  }
  return actions;
});

/** A planned action that changes a mount, as opposed to one that keeps it or reports a conflict. */
type ChangeAction = {
  readonly action: "create" | "remove";
  readonly evidence: ReportedDocsManagedLink;
};

const isChange = (action: DocsLinkAction): action is ChangeAction =>
  action.action === "create" || action.action === "remove";

const destinationChanged = "The destination changed after planning; retry reconciliation.";

/** The intents of mount actions: one for every link a plan creates or removes. */
const intentsOf = (plans: ReadonlyArray<{ readonly actions: ReadonlyArray<DocsLinkAction> }>) =>
  plans
    .flatMap((plan) => plan.actions)
    .flatMap((action): ReadonlyArray<LinkIntent> =>
      isChange(action)
        ? [{ _tag: action.action, link: docsLink(storedDocsManagedLink(action.evidence)) }]
        : [],
    );

/**
 * The journal entries for the mount plans of one apply: one for every destination they create,
 * replace or remove, exactly as agent links are prepared.
 */
export const mountPreparedBatchOf = (
  plans: ReadonlyArray<{ readonly actions: ReadonlyArray<DocsLinkAction> }>,
): ReadonlyArray<JournalEntry> => preparedBatchOf(intentsOf(plans));

/**
 * How docs reports each reason a planned mount change did not happen, where it publishes its own
 * code and sentence. Unsafe parents and filesystem failures keep the engine's code and message.
 */
export const mountChangeFailures = {
  "source-changed": {
    code: "docs-source-changed",
    message: "The docs directory changed after planning.",
  },
  "destination-occupied": { code: "docs-destination-changed", message: destinationChanged },
  "destination-not-owned": { code: "docs-destination-changed", message: destinationChanged },
  unverified: {
    code: "docs-verification-failed",
    message: "The docs mutation could not be verified; retry to recover.",
  },
} as const satisfies Record<
  Exclude<LinkFailureCode, "parents-unsafe" | "filesystem-failure">,
  { readonly code: string; readonly message: string }
>;

/** The outcome of a planned mount change, given how it failed if it did. */
const mountChangeOutcome = (
  action: ChangeAction,
  failure: LinkFailure | undefined,
): DocsLinkOutcome => {
  if (failure === undefined) return { _tag: "applied", action };
  if (failure.code === "parents-unsafe")
    return { _tag: "failed", action, code: failure.reason, message: failure.message };
  if (failure.code === "filesystem-failure")
    return { _tag: "failed", action, code: failure.code, message: failure.message };
  return { _tag: "failed", action, ...mountChangeFailures[failure.code] };
};

/** Applies one planned create or remove through the engine, reporting it in mount terms. */
const applyMountChange = Effect.fnUntraced(function* (
  ledger: LinkLedger,
  action: ChangeAction,
): Effect.fn.Return<DocsLinkOutcome, never, Destination | FileSystem.FileSystem | Path.Path> {
  const evidence = storedDocsManagedLink(action.evidence);
  const link = docsLink(evidence);
  if (action.action === "create") {
    const result = yield* createLink(ledger, link, docsRelativeTarget(evidence));
    return mountChangeOutcome(action, describeCreate(result));
  }
  const failure = describeRemove(yield* removeLink(ledger, link));
  if (failure === undefined) conclude(ledger, link, "retire");
  else concludeUnchanged(ledger, link);
  return mountChangeOutcome(action, failure);
});

/**
 * Runs the actions of one mount plan, in plan order, against an apply's ledger. An action on a
 * destination an earlier apply left prepared is skipped: that entry blocks only its destination.
 */
export const applyMountActions = Effect.fnUntraced(function* (
  ledger: LinkLedger,
  plan: {
    readonly actions: ReadonlyArray<DocsLinkAction>;
    readonly issues: ReadonlyArray<DocsIssue>;
  },
): Effect.fn.Return<DocsLinkApplication, never, Destination | FileSystem.FileSystem | Path.Path> {
  const actions = yield* Effect.forEach(plan.actions, (action) =>
    Effect.gen(function* (): Effect.fn.Return<
      DocsLinkOutcome,
      never,
      Destination | FileSystem.FileSystem | Path.Path
    > {
      if (isBlocked(ledger, action.evidence))
        return { _tag: "skipped", action, reason: "recovery-pending" };
      if (action.action === "conflict")
        return { _tag: "blocked", action, code: action.code, message: action.message };
      return isChange(action)
        ? yield* applyMountChange(ledger, action)
        : { _tag: "applied", action };
    }),
  );
  return {
    actions,
    issues: plan.issues,
    kind: "docs-reconciliation-application" as const,
    complete: plan.issues.length === 0 && actions.every((action) => action._tag === "applied"),
  };
});

/** Applies exact planned mounts as one prepared batch (see `runPreparedBatch`). */
export const applyMountPlan = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  plan: {
    readonly actions: ReadonlyArray<DocsLinkAction>;
    readonly issues: ReadonlyArray<DocsIssue>;
  },
) {
  return yield* runPreparedBatch(writer, mountPreparedBatchOf([plan]), (ledger) =>
    applyMountActions(ledger, plan),
  );
});

/**
 * Removes the mounts a validated lifecycle removal plan names. The plan's batch already owes
 * every one of them, so a mount that cannot be removed safely keeps its obligation with the reason
 * and a later `clean` retries it, as for an agent link.
 */
export const removeMounts = Effect.fnUntraced(function* (
  ledger: LinkLedger,
  evidence: ReadonlyArray<ReportedDocsManagedLink>,
): Effect.fn.Return<
  ReadonlyArray<DocsLinkOutcome>,
  never,
  Destination | FileSystem.FileSystem | Path.Path
> {
  return yield* Effect.forEach(evidence, (reported) =>
    Effect.gen(function* (): Effect.fn.Return<
      DocsLinkOutcome,
      never,
      Destination | FileSystem.FileSystem | Path.Path
    > {
      const action: DocsLinkAction = { action: "remove", evidence: reported };
      const link = docsLink(storedDocsManagedLink(reported));
      if (isBlocked(ledger, link)) return { _tag: "skipped", action, reason: "recovery-pending" };
      const failure = describeRemove(yield* removeLink(ledger, link));
      if (failure === undefined) {
        concludeSettled(ledger, link);
        return { _tag: "applied", action };
      }
      concludeResult(ledger, link, { _tag: failure.conclusion, message: failure.message });
      if (failure.code === "filesystem-failure")
        return { _tag: "failed", action, code: failure.code, message: failure.message };
      return {
        _tag: "blocked",
        action,
        code: failure.code === "parents-unsafe" ? failure.reason : "docs-destination-modified",
        message: failure.message,
      };
    }),
  );
});
