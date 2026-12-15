import { Effect, Path, Result } from "effect";
import { withStateCheckpointWriter, type StateOptions } from "../../services/state-store.ts";
import { type State } from "../../domain/state/state-schema.ts";
import { readInvocationSnapshot } from "../snapshot/command-snapshot.ts";
import { managedLinksOf } from "../../domain/links/link-record-schema.ts";
import { compareCodeUnits } from "@tackup/definitions";
import { allChoices } from "../../domain/state/state-intent.ts";
import { inspectSources } from "../sources/source.ts";
import { sourceDisplayName } from "./import-destination.ts";
import { importFailure, importFileFailure } from "./import-error.ts";
import {
  importStateOf,
  observeImports,
  resolveImport,
  type SourceImport,
} from "./import-inspect.ts";
import type {
  ImportRemovalApplication,
  ImportRemovalPlan,
} from "../../domain/imports/import-schema.ts";
import { recoverStaging, removeImports } from "./import-write.ts";
import { compareFolderToRecord, localChangeSummary, type LocalChange } from "./local-change.ts";
import { declarationFileName } from "../sources/declaration-file.ts";

const namespaceText = (namespace: { readonly _tag: string; readonly projectName?: string }) =>
  namespace._tag === "user" ? "user" : `project ${namespace.projectName ?? ""}`;

/** Settles the staging folder of every healthy registered source that holds one. */
const recoverEverywhere = Effect.fnUntraced(function* (state: State) {
  const inspections = yield* inspectSources(state);
  const lines = yield* Effect.forEach(
    inspections.filter(
      (inspection) => inspection.status === "healthy" && inspection.origin !== "builtin",
    ),
    (inspection) =>
      recoverStaging(inspection.registration.canonicalPath).pipe(
        // A source whose imports cannot be settled must not block the removal of another.
        Effect.catch(() => Effect.succeed([] as ReadonlyArray<string>)),
      ),
  );
  return lines.flat();
});

const planFor = Effect.fnUntraced(function* (state: State, reference: string, force: boolean) {
  const path = yield* Path.Path;
  const inspections = yield* inspectSources(state);
  const observed = yield* observeImports(inspections);
  const item = yield* resolveImport(observed.imports, reference);
  const { record, inspection } = item;
  const folder = path.join(inspection.registration.canonicalPath, record.path);
  const change = yield* compareFolderToRecord(folder, record);
  const own = inspection.registration.id;
  const delivered = [
    ...new Set(
      managedLinksOf(state.data.links)
        .filter(
          (evidence) =>
            evidence.sourceRegistrationId === own &&
            evidence.address.kind === "skill" &&
            evidence.address.name === item.name,
        )
        .map((evidence) =>
          evidence.target._tag === "user" ? "user" : `project ${evidence.target.projectName}`,
        ),
    ),
  ].sort(compareCodeUnits);
  const picks = allChoices(state)
    .filter(
      (choice) =>
        choice.address.kind === "skill" &&
        choice.address.name === item.name &&
        choice.address.sourceRegistrationId === own,
    )
    .map((choice) => ({
      namespace: namespaceText(choice.namespace),
      address: `${choice.decision} ${choice.address.name}`,
    }));
  const plan: ImportRemovalPlan = {
    kind: "import-removal-plan",
    reference: item.reference,
    source: sourceDisplayName(inspection),
    registrationId: own,
    name: item.name,
    path: record.path,
    location: record.location,
    revision: record.revision,
    folderPresent: change.state !== "missing",
    files: record.files.length,
    local: importStateOf(change),
    delivered,
    picks,
    force,
  };
  return { plan, item, change };
});

/** Refuses to delete a locally changed folder unless the operator forced it. */
const refuseLocalChanges = (item: SourceImport, change: LocalChange, force: boolean) =>
  change.state === "changed" && force === false
    ? importFailure(
        "import-removal-blocked",
        `${item.record.path} has local changes (${localChangeSummary(change)}). Removing it deletes them and Tack keeps no copy. Repeat with --force to see the full list and delete it anyway.`,
        { changes: localChangeSummary(change) },
      )
    : undefined;

/**
 * Previews the removal of one imported skill, offline: what is deleted and what it affects. A
 * locally changed folder is refused unless `force`, which lists every change that will be lost.
 */
export const planImportRemoval = Effect.fn("imports.planImportRemoval")(function* (
  stateOptions: StateOptions,
  reference: string,
  force: boolean,
) {
  const { state } = yield* readInvocationSnapshot(stateOptions);
  const { plan, item, change } = yield* planFor(state, reference, force);
  const refusal = refuseLocalChanges(item, change, force);
  return refusal === undefined ? plan : yield* refusal;
});

/**
 * Deletes one imported skill's folder and record under the writer lock. A locally changed folder
 * needs `force`; Tack keeps no copy of what it deletes. A record whose folder is gone drops alone.
 */
export const removeImport = Effect.fn("imports.removeImport")(function* (
  stateOptions: StateOptions,
  reference: string,
  force: boolean,
) {
  return yield* withStateCheckpointWriter(stateOptions, (writer) =>
    Effect.gen(function* () {
      const first = yield* planFor(writer.current(), reference, force).pipe(Effect.result);
      // A removal killed after its record was rewritten leaves a reference that no longer
      // resolves but a staging folder that still needs settling, so every source is settled.
      const recovered = Result.isSuccess(first)
        ? yield* recoverStaging(first.success.item.inspection.registration.canonicalPath)
        : yield* recoverEverywhere(writer.current());
      const second = yield* planFor(writer.current(), reference, force).pipe(Effect.result);
      if (Result.isFailure(second)) {
        const name = reference.slice(reference.indexOf(":") + 1);
        const finished = recovered.find(
          (line) =>
            line.startsWith("Finished the interrupted removal of ") && line.endsWith(`/${name}.`),
        );
        // The interrupted removal of this very skill was the one just finished.
        if (finished !== undefined)
          return {
            plan: undefined,
            applied: {
              kind: "import-removal-application",
              reference,
              removed: [],
              recovered,
            } satisfies ImportRemovalApplication,
          };
        return yield* second.failure;
      }
      const { plan, item, change } = second.success;
      const refusal = refuseLocalChanges(item, change, force);
      if (refusal !== undefined) return yield* refusal;
      yield* removeImports(item.inspection.registration.canonicalPath, [
        { path: item.record.path, record: item.record, folderPresent: plan.folderPresent },
      ]);
      const applied: ImportRemovalApplication = {
        kind: "import-removal-application",
        reference: item.reference,
        removed: [...(plan.folderPresent ? [`${item.record.path}/`] : []), declarationFileName],
        recovered,
      };
      return { plan, applied };
    }),
  ).pipe(
    Effect.catchTag("PlatformError", (error) => Effect.fail(importFileFailure(reference)(error))),
  );
});
