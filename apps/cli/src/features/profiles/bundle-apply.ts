import { Effect, FileSystem, Path, Schema } from "effect";
import { BundleManifestSchema } from "../../domain/bundles/bundle-schema.ts";
import { readBundleArchive } from "./bundle-read.ts";
import { bundleFileFailure } from "./bundle-file-failure.ts";
import {
  inspectProfileTarget,
  withProfileApplication,
  type ProfileTargetRequest,
} from "./profile-target.ts";
import { planBundleRetention, writeBundlePayload } from "./bundle-retention.ts";
import { inspectBundleProjection, withBundleSources } from "./bundle-snapshot.ts";
import {
  isApplicablePlan,
  planProfileApply,
  profileApplyPlanFields,
  ProfileDeliveryApplicationSchema,
  recoverAfterPreflight,
  type ProfileApplyPlan,
} from "./profile-apply.ts";
import {
  applySyncPlan,
  withoutSyncedRecords,
  type SyncApplication,
  type SyncPlan,
} from "../reconciliation/sync-command.ts";
import { removeEmptyFolders } from "../empty-folders.ts";
import { removeBundleRevisions, removePayloadFolder } from "../removal/bundle-revisions.ts";
import type { PreviewOrApplied } from "../../domain/plan-and-apply.ts";
import type { SourceRegistration } from "../../domain/sources/source-schema.ts";
import {
  BundleRevisionOutcomesSchema,
  BundleRevisionPlanSchema,
} from "../../domain/state/bundle-revision-schema.ts";
import { planBundleRevisions } from "../../domain/state/bundle-use.ts";
import type { ProfileApplication } from "../../domain/state/profile-application-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { readInvocationSnapshot, type CommandSnapshot } from "../snapshot/command-snapshot.ts";
import { withStateCheckpointWriter, type StateOptions } from "../../services/state-store.ts";

export type BundleApplyRequest = ProfileTargetRequest & {
  readonly file: string;
  readonly apply: boolean;
  readonly cwd: string;
};
/**
 * The `bundle apply` plan payload: a fixed profile application of the verified bundle,
 * with its manifest once read and the sources it retains for it.
 */
export const BundleApplyPlanSchema = Schema.Struct({
  kind: Schema.Literal("bundle-apply"),
  ...profileApplyPlanFields,
  bundle: Schema.optionalKey(BundleManifestSchema),
  sources: Schema.Array(
    Schema.Struct({ sourceKey: Schema.String, registrationId: Schema.String, path: Schema.String }),
  ),
  /** What the apply does with the other bundle revisions; absent when it has nothing to say of one. */
  bundleRevisions: Schema.optionalKey(BundleRevisionPlanSchema),
});

/** The delivery a `bundle apply` made, and what became of each revision its plan removes. */
export const BundleApplicationSchema = ProfileDeliveryApplicationSchema.mapFields((fields) => ({
  ...fields,
  bundleRevisions: Schema.optionalKey(BundleRevisionOutcomesSchema),
}));

/** A `bundle apply` plan, with the sync plan its delivery applies like `profile apply`. */
export type BundleApplyPlan = typeof BundleApplyPlanSchema.Type & { readonly sync?: SyncPlan };
export type BundleApplyResult = PreviewOrApplied<
  BundleApplyPlan,
  SyncApplication & Pick<typeof BundleApplicationSchema.Type, "bundleRevisions">
>;
const refusal = (file: string, findings: ProfileApplyPlan["findings"]): BundleApplyPlan => ({
  kind: BundleApplyPlanSchema.fields.kind.literal,
  reference: file,
  targets: [],
  existing: [],
  direct: [],
  required: [],
  delivery: { notes: [], skipped: [], incomplete: false },
  effects: [],
  findings,
  refused: true,
  sources: [],
});

/** The state once a bundle's sources are registered and its profile is the fixed application. */
const withRetainedApplication = (
  state: State,
  registrations: ReadonlyArray<SourceRegistration>,
  application: ProfileApplication,
) => withProfileApplication(withBundleSources(state, registrations), application);

const prepareBundleApply = Effect.fnUntraced(function* (
  options: StateOptions,
  request: BundleApplyRequest,
  snapshot: CommandSnapshot,
) {
  const boundary = yield* inspectProfileTarget(snapshot.state, options, request);
  if (boundary.findings.length > 0)
    return {
      plan: {
        ...refusal(request.file, boundary.findings),
        targets: boundary.targets,
        existing: boundary.existing,
      },
      retention: undefined,
    };
  const archive = yield* readBundleArchive(request.file);
  const retention = yield* planBundleRetention(snapshot.state, options, archive.manifest);
  const verified = yield* inspectBundleProjection(
    snapshot.state,
    retention.registrations,
    archive.manifest,
    archive.entries,
  );
  const applied = yield* planProfileApply(
    options,
    { ...request, reference: verified.reference },
    verified.snapshot,
    verified.verifiedProfile,
  );
  const bundleRevisions = isApplicablePlan(applied)
    ? planBundleRevisions(
        snapshot.state,
        withoutSyncedRecords(
          withRetainedApplication(snapshot.state, retention.registrations, applied.application),
          applied.sync,
        ),
        archive.manifest.identity,
      )
    : undefined;
  const plan: BundleApplyPlan = {
    ...applied,
    ...(bundleRevisions === undefined ? {} : { bundleRevisions }),
    ...(retention.payload === "rewrite"
      ? {
          delivery: {
            ...applied.delivery,
            notes: [
              ...applied.delivery.notes,
              `The files of this bundle revision at ${retention.directory} are damaged and nothing refers to them: Tack removes that folder and writes it again from the archive.`,
            ],
          },
        }
      : {}),
    kind: BundleApplyPlanSchema.fields.kind.literal,
    bundle: archive.manifest,
    sources: retention.registrations.map((source) => ({
      sourceKey: source.bundle?.sourceKey ?? "",
      registrationId: source.id,
      path: source.canonicalPath,
    })),
  };
  return { plan, retention: { ...retention, archive } };
});

/**
 * Validates complete boundary and artifact before retaining/registering projections or replacing
 * intent, then delivers it and removes each earlier bundle revision nothing refers to any more.
 */
export const runBundleApply = Effect.fn("profiles.runBundleApply")(function* (
  options: StateOptions,
  request: BundleApplyRequest,
) {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const preview = yield* prepareBundleApply(
        options,
        request,
        yield* readInvocationSnapshot(options),
      );
      if (request.apply === false || preview.plan.refused === true) return { plan: preview.plan };
      return yield* withStateCheckpointWriter(options, (writer) =>
        Effect.gen(function* () {
          const { retention, plan } = yield* recoverAfterPreflight(
            writer,
            (snapshot) => prepareBundleApply(options, request, snapshot),
            (prepared) => prepared.retention !== undefined && isApplicablePlan(prepared.plan),
          );
          if (retention === undefined || isApplicablePlan(plan) === false) return { plan };
          if (retention.payload !== "reuse") {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            if (retention.payload === "rewrite") yield* removePayloadFolder(retention.directory);
            yield* fs.makeDirectory(path.dirname(retention.directory), { recursive: true });
            // Creating the folder fails when one is there, so Tack registers only a folder it just
            // made, before it writes the first file. An apply that stops from here on leaves a
            // registered revision that nothing refers to, which the same apply writes again and the
            // commands that remove such a revision find. A folder Tack could not register goes, as
            // the next apply would refuse it.
            yield* Effect.uninterruptible(
              fs.makeDirectory(retention.directory).pipe(
                Effect.andThen(
                  writer
                    .checkpoint((state) =>
                      Effect.succeed({
                        state: withBundleSources(state, retention.registrations),
                        value: undefined,
                      }),
                    )
                    .pipe(
                      Effect.tapError(() =>
                        removeEmptyFolders(path.dirname(retention.directory), [
                          path.basename(retention.directory),
                        ]),
                      ),
                    ),
                ),
              ),
            );
            yield* writeBundlePayload(
              retention.directory,
              retention.archive.entries,
              retention.archive.manifest,
            );
          }
          yield* writer.checkpoint((state) =>
            Effect.succeed({
              state: withRetainedApplication(state, retention.registrations, plan.application),
              value: undefined,
            }),
          );
          const delivered = yield* applySyncPlan(writer, plan.sync);
          // The earlier revisions go last: until the links moved, they pointed into one.
          const { outcomes, state: kept } = yield* removeBundleRevisions(
            writer.stateDirectory,
            writer.current(),
            plan.bundleRevisions,
          );
          yield* writer.checkpoint(() => Effect.succeed({ state: kept, value: undefined }));
          return {
            plan,
            applied: {
              ...delivered,
              ...(outcomes.length === 0 ? {} : { bundleRevisions: outcomes }),
            },
          };
        }),
      );
    }),
  ).pipe(
    // Every write that can fail here runs before the checkpoint that records the application, so
    // nothing was applied: at most, the revision is registered with some of its files.
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(bundleFileFailure(request.file)(error)),
    ),
    Effect.catchTag("BundleError", (error) =>
      Effect.succeed({
        plan: refusal(request.file, [{ code: error.code, message: error.message }]),
      }),
    ),
    Effect.map((result): BundleApplyResult => result),
  );
});
