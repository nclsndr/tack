import { compareCodeUnits } from "@tackup/definitions";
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
  mountLink,
  mountRelativeTarget,
  reportMountLink,
  storedMountLink,
  tackIgnorePathOf,
  tackIgnoreText,
  type MountLink,
  type MountAction,
  type MountApplication,
  type MountPlan,
  type MountOutcome,
  type MountRemovalAction,
  type ReportedMountLink,
} from "../../domain/links/mount-schema.ts";

/**
 * The core's mount planner. An extension's sync contribution says which mounts each project wants;
 * this module plans them against the recorded mounts, prepares them in the one journal, applies
 * them and removes them, with the proofs of the mount delivery kind. It knows no extension.
 */

/** Reports why a planned link's parents are unsafe, or undefined when they are ordinary directories. */
const planParentConflict = (evidence: MountLink) => {
  const link = mountLink(evidence);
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
  evidence: MountLink,
): Effect.fn.Return<MountRemovalAction, never, Destination | FileSystem.FileSystem | Path.Path> {
  const unsafe = yield* planParentConflict(evidence);
  const observed = yield* observeDestination(evidence.destinationPath);
  const claim = yield* classifyDestination(observed, mountLink(evidence));
  const reported = reportMountLink(evidence);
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
  readonly desired: ReadonlyArray<MountLink>;
  /** The recorded mounts the plan covers: any of them it no longer wants is removed. */
  readonly owned: ReadonlyArray<MountLink>;
  /** Whether a recorded mount is retained although it is not wanted, such as an unavailable one. */
  readonly retained: (evidence: MountLink) => boolean;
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
  const actions: MountAction[] = [];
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
    const claim = yield* classifyDestination(observed, mountLink(evidence));
    const replacing =
      prior !== undefined &&
      actions.some(
        (action) =>
          action.action === "remove" &&
          action.evidence.destinationPath === evidence.destinationPath,
      );
    actions.push(
      unsafe !== undefined
        ? { action: "conflict", evidence: reportMountLink(evidence), ...unsafe }
        : prior !== undefined &&
            prior.sourceDirectoryPath === evidence.sourceDirectoryPath &&
            isOwnedClaim(claim)
          ? { action: "keep", evidence: reportMountLink(evidence) }
          : claim === "absent" || replacing === true
            ? { action: "create", evidence: reportMountLink(evidence) }
            : {
                action: "conflict",
                evidence: reportMountLink(evidence),
                code: "docs-destination-occupied",
                message:
                  "Existing entries are not adopted or overwritten. Move the conflicting entry, then reconcile again.",
              },
    );
  }
  return actions;
});

/**
 * The `.tack/.gitignore` files a plan's mounts need and that are absent: one per root whose
 * `.tack` folder the plan creates or keeps a mount in. A present file is never rewritten, whoever
 * wrote it.
 */
export const planIgnoreFiles = Effect.fnUntraced(function* (actions: ReadonlyArray<MountAction>) {
  const fileSystem = yield* FileSystem.FileSystem;
  const wanted = new Set(
    actions.flatMap((action) => {
      const file = action.action === "conflict" ? undefined : tackIgnorePathOf(action.evidence);
      return action.action === "remove" || file === undefined ? [] : [file];
    }),
  );
  return yield* Effect.filter([...wanted].toSorted(compareCodeUnits), (file) =>
    fileSystem.exists(file).pipe(
      Effect.map((exists) => exists === false),
      Effect.orElseSucceed(() => false),
    ),
  );
});

/**
 * Writes each planned `.tack/.gitignore` whose folder now holds an applied mount. The write fails
 * rather than replace a file that appeared since planning, and a failure is reported as an issue.
 */
const writeIgnoreFiles = Effect.fnUntraced(function* (
  files: ReadonlyArray<string>,
  outcomes: ReadonlyArray<MountOutcome>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const mounted = new Set(
    outcomes.flatMap((outcome) => {
      const file =
        outcome._tag === "applied" && outcome.action.action !== "remove"
          ? tackIgnorePathOf(outcome.action.evidence)
          : undefined;
      return file === undefined ? [] : [file];
    }),
  );
  const results = yield* Effect.forEach(
    files.filter((file) => mounted.has(file)),
    (file) =>
      fileSystem.writeFileString(file, tackIgnoreText, { flag: "wx" }).pipe(
        Effect.as({ file, written: true }),
        Effect.orElseSucceed(() => ({ file, written: false })),
      ),
  );
  return {
    written: results.flatMap(({ file, written }) => (written ? [file] : [])),
    issues: results.flatMap(({ file, written }) =>
      written
        ? []
        : [
            {
              code: "tack-ignore-file-not-written",
              message:
                "Tack could not write this .gitignore in its .tack folder; ignore /.tack/ in the repository's .gitignore.",
              subject: { destinationPath: file },
            },
          ],
    ),
  };
});

/** A planned action that changes a mount, as opposed to one that keeps it or reports a conflict. */
type ChangeAction = {
  readonly action: "create" | "remove";
  readonly evidence: ReportedMountLink;
};

const isChange = (action: MountAction): action is ChangeAction =>
  action.action === "create" || action.action === "remove";

const destinationChanged = "The destination changed after planning; retry reconciliation.";

/** The intents of mount actions: one for every link a plan creates or removes. */
const intentsOf = (plans: ReadonlyArray<{ readonly actions: ReadonlyArray<MountAction> }>) =>
  plans
    .flatMap((plan) => plan.actions)
    .flatMap((action): ReadonlyArray<LinkIntent> =>
      isChange(action)
        ? [{ _tag: action.action, link: mountLink(storedMountLink(action.evidence)) }]
        : [],
    );

/**
 * The journal entries for the mount plans of one apply: one for every destination they create,
 * replace or remove, exactly as harness links are prepared.
 */
export const mountPreparedBatchOf = (
  plans: ReadonlyArray<{ readonly actions: ReadonlyArray<MountAction> }>,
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
): MountOutcome => {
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
): Effect.fn.Return<MountOutcome, never, Destination | FileSystem.FileSystem | Path.Path> {
  const evidence = storedMountLink(action.evidence);
  const link = mountLink(evidence);
  if (action.action === "create") {
    const result = yield* createLink(ledger, link, mountRelativeTarget(evidence));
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
  plan: Pick<MountPlan, "actions" | "ignoreFiles" | "issues" | "owner">,
): Effect.fn.Return<MountApplication, never, Destination | FileSystem.FileSystem | Path.Path> {
  const actions = yield* Effect.forEach(plan.actions, (action) =>
    Effect.gen(function* (): Effect.fn.Return<
      MountOutcome,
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
  const ignore = yield* writeIgnoreFiles(plan.ignoreFiles ?? [], actions);
  const issues = [...plan.issues, ...ignore.issues];
  return {
    actions,
    issues,
    ...(ignore.written.length === 0 ? {} : { ignoreFiles: ignore.written }),
    kind: "mount-application" as const,
    owner: plan.owner,
    complete: issues.length === 0 && actions.every((action) => action._tag === "applied"),
  };
});

/** Applies exact planned mounts as one prepared batch (see `runPreparedBatch`). */
export const applyMountPlan = Effect.fnUntraced(function* (
  writer: StateCheckpointWriter,
  plan: Pick<MountPlan, "actions" | "ignoreFiles" | "issues" | "owner">,
) {
  return yield* runPreparedBatch(writer, mountPreparedBatchOf([plan]), (ledger) =>
    applyMountActions(ledger, plan),
  );
});

/**
 * Removes the mounts a validated lifecycle removal plan names. The plan's batch already owes
 * every one of them, so a mount that cannot be removed safely keeps its obligation with the reason
 * and a later `clean` retries it, as for a harness link.
 */
export const removeMounts = Effect.fnUntraced(function* (
  ledger: LinkLedger,
  evidence: ReadonlyArray<ReportedMountLink>,
): Effect.fn.Return<
  ReadonlyArray<MountOutcome>,
  never,
  Destination | FileSystem.FileSystem | Path.Path
> {
  return yield* Effect.forEach(evidence, (reported) =>
    Effect.gen(function* (): Effect.fn.Return<
      MountOutcome,
      never,
      Destination | FileSystem.FileSystem | Path.Path
    > {
      const action: MountAction = { action: "remove", evidence: reported };
      const link = mountLink(storedMountLink(reported));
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
