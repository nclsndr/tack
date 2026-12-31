import { Effect, FileSystem, Path } from "effect";
import { adapterDescriptor } from "../../domain/adapters/adapter.ts";
import {
  hookSettingsPath,
  sharedHookFileIssue,
  sharedHookSettingsPath,
} from "../../domain/adapters/adapter-layout.ts";
import { choiceNamespaceIdentity } from "../../domain/choices/choice-schema.ts";
import { selectedDependencyAddresses } from "../../domain/choices/dependency-resolution.ts";
import {
  UnsyncedHookEntriesSchema,
  type SettingsFileApplication,
  type SettingsFilePlan,
  type UnsyncedHookEntries,
} from "../../domain/settings-entries/plan-schema.ts";
import {
  documentAfter,
  planSettingsFile,
  recordsAfter,
  selectedHookOf,
  unreadableConflictOf,
  type SelectedHook,
  type SettingsObservation,
} from "../../domain/settings-entries/planning.ts";
import {
  readSettingsDocument,
  settingsText,
} from "../../domain/settings-entries/settings-document.ts";
import type { SettingsEntryRecord } from "../../domain/settings-entries/record-schema.ts";
import { parseExactJson } from "../../domain/identity/exact-json.ts";
import { sortAndDedupeBy, sortAndDedupeStrings } from "../../domain/identity/ordering.ts";
import { deepStrictEqual } from "../../domain/identity/portable.ts";
import { physicalDestinationIdentity } from "../../domain/links/link-record-schema.ts";
import {
  managedLinkTargetIdentity,
  managedLinkTargetNamespace,
} from "../../domain/links/managed-link-schema.ts";
import type { ReconciliationPlan } from "../../domain/reconciliation/reconciliation-schema.ts";
import {
  isEntryOfKind,
  resourceAddressIdentity,
  type Catalog,
  type HookCatalogEntry,
} from "../../domain/sources/catalog-schema.ts";
import type { State } from "../../domain/state/state-schema.ts";
import { projectHookAdaptersOf, unsyncedReasonOf } from "../../domain/state/state-intent.ts";
import type { StateCheckpointWriter } from "../../services/state-store.ts";
import { canonicalHome, writeFileStaged } from "../file-access.ts";

/** Reads a settings file: absent, a document Tack can write into, or the issue that stops it. */
const observeSettings = Effect.fnUntraced(function* (settingsPath: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const read = yield* fileSystem.readFileString(settingsPath).pipe(
    Effect.map((text) => ({ _tag: "text", text }) as const),
    Effect.catch((error) =>
      Effect.succeed(
        error.reason._tag === "NotFound"
          ? ({ _tag: "absent" } as const)
          : ({ _tag: "unreadable", issue: "cannot-read" } as const),
      ),
    ),
  );
  if (read._tag !== "text") return { observation: read, text: undefined };
  const parsed = yield* Effect.try(() => parseExactJson(read.text)).pipe(
    Effect.map(readSettingsDocument),
    Effect.orElseSucceed(() => ({ issue: "not-json" }) as const),
  );
  const observation: SettingsObservation =
    "document" in parsed
      ? { _tag: "document", document: parsed.document }
      : { _tag: "unreadable", issue: parsed.issue };
  return { observation, text: read.text };
});

/** Tack's records of one settings file, whichever target, adapter or source they are for. */
const recordsOfFile = (records: ReadonlyArray<SettingsEntryRecord>, settingsPath: string) =>
  records.filter(
    (record) =>
      physicalDestinationIdentity(record.settingsPath) ===
      physicalDestinationIdentity(settingsPath),
  );

/** Planning options a sync passes through. */
export type HookEntryOptions = {
  /** The one source a sync covers; every record and hook of another source is left as it is. */
  readonly sourceRegistrationId?: string;
  /** Write again a selected hook's groups that were changed, and adopt identical ones. */
  readonly force: boolean;
  /** The operator's home folder, whose hook files no project takes, or undefined when unknown. */
  readonly home: string | undefined;
};

/** Whether a settings file's plan has something to write or record. */
const hasActions = (plan: SettingsFilePlan) => plan.actions.length > 0;

/**
 * Plans the settings entries of every unit of a reconciliation plan whose adapter writes hooks: for
 * its settings file, the hooks its namespace selects against Tack's records of that file. A file
 * with nothing to do and no conflict is left out, and so is a unit whose namespace has no
 * resolution: Tack removes nothing it cannot decide about.
 */
export const planHookEntries = Effect.fnUntraced(function* (
  state: State,
  catalog: Pick<Catalog, "entries">,
  plan: ReconciliationPlan,
  options: HookEntryOptions,
) {
  const home = yield* canonicalHome(options.home);
  const inScope = (address: { readonly sourceRegistrationId: string }) =>
    options.sourceRegistrationId === undefined ||
    address.sourceRegistrationId === options.sourceRegistrationId;
  const hooks = new Map(
    catalog.entries
      .filter((entry): entry is HookCatalogEntry => isEntryOfKind(entry, "hook"))
      .map((entry) => [resourceAddressIdentity(entry.address), entry]),
  );
  // A kept adapter is disabled: it writes no hook, and its records stay as they are.
  const units = plan.units.flatMap((unit) => {
    const namespace = choiceNamespaceIdentity(managedLinkTargetNamespace(unit.target));
    const resolution = plan.namespaceResolutions.find(
      (each) => choiceNamespaceIdentity(each.namespace) === namespace,
    )?.resolution;
    if (unit.keptBy !== undefined || resolution === undefined) return [];
    const settingsPath =
      unit.delivery.hook === "delivered"
        ? hookSettingsPath(
            unit.adapter,
            unit.target,
            projectHookAdaptersOf(state.data, unit.target),
          )
        : undefined;
    // A file Tack recorded entries in for this adapter and target, and no longer writes hooks to,
    // such as the shared hook file of a project whose hooks were turned off, has every hook taken
    // out of it.
    const left = [
      ...new Set(
        (state.data.settingsEntries ?? [])
          .filter(
            (record) =>
              record.adapter === unit.adapter &&
              managedLinkTargetIdentity(record.target) === managedLinkTargetIdentity(unit.target) &&
              record.settingsPath !== settingsPath,
          )
          .map((record) => record.settingsPath),
      ),
    ];
    const { hookEvents, hookHandlers } = adapterDescriptor(unit.adapter);
    const unitFile = { ...unit, resolution, events: hookEvents, handlers: hookHandlers };
    return [
      ...(settingsPath === undefined ? [] : [{ ...unitFile, settingsPath, delivers: true }]),
      ...left.map((path) => ({ ...unitFile, settingsPath: path, delivers: false })),
    ];
  });
  // Two targets never own one file: a shared hook file that another target writes too, or recorded
  // entries in, is left to it.
  const ownersOf = (settingsPath: string) =>
    new Set(
      [...units, ...(state.data.settingsEntries ?? [])]
        .filter(
          (each) =>
            physicalDestinationIdentity(each.settingsPath) ===
            physicalDestinationIdentity(settingsPath),
        )
        .map((each) => managedLinkTargetIdentity(each.target)),
    );
  // The rule `project hooks enable` refuses by holds in every sync, as a root can join the project
  // later: a project's plan changes nothing in the user's own hook file, and writes no hook into one
  // it cannot tell from it. The user's plan covers every record of the user's file, so it alone takes
  // out what a project recorded there.
  const planned = units.flatMap((unit) => {
    const isShared = unit.settingsPath === sharedHookSettingsPath(unit.adapter, unit.target);
    const issue = isShared ? sharedHookFileIssue(unit.adapter, unit.settingsPath, home) : undefined;
    const sharedFile = unit.delivers ? issue : undefined;
    const isOthers = isShared && (issue === "user-file" || ownersOf(unit.settingsPath).size > 1);
    return isOthers && sharedFile === undefined ? [] : [{ ...unit, sharedFile }];
  });
  const plans = yield* Effect.forEach(planned, (unit) =>
    Effect.gen(function* () {
      const selected = (unit.delivers ? selectedDependencyAddresses(unit.resolution) : []).flatMap(
        (address): ReadonlyArray<SelectedHook> => {
          const hook = hooks.get(resourceAddressIdentity(address));
          return hook === undefined || inScope(address) === false ? [] : [selectedHookOf(hook)];
        },
      );
      const fileRecords = recordsOfFile(state.data.settingsEntries ?? [], unit.settingsPath);
      const records =
        unit.sharedFile === undefined
          ? fileRecords.filter(({ resource }) => inScope(resource))
          : [];
      // A file this plan changes nothing in is not read, so its issues stay its owner's.
      const { observation } =
        unit.sharedFile === undefined
          ? yield* observeSettings(unit.settingsPath)
          : { observation: { _tag: "absent" } as const };
      return planSettingsFile({
        settingsPath: unit.settingsPath,
        adapter: unit.adapter,
        target: unit.target,
        selected,
        records,
        fileRecords,
        observation,
        ...(unit.sharedFile === undefined ? {} : { sharedFile: unit.sharedFile }),
        ...(unit.events === undefined ? {} : { events: unit.events }),
        ...(unit.handlers === undefined ? {} : { handlers: unit.handlers }),
        force: options.force,
      });
    }),
  );
  return plans.filter(
    (file) => hasActions(file) || file.conflicts.length > 0 || file.skipped.length > 0,
  );
});

/**
 * Plans taking recorded hook entries out of their settings files, one plan per file in code-unit
 * order: what a sync does with hooks no longer selected, so the same ownership rules decide what
 * leaves the file and what stays as the operator's.
 *
 * @param taken - Whether the removal takes out the entries of a record; every other record stays.
 */
export const planHookEntryRemoval = (
  records: ReadonlyArray<SettingsEntryRecord>,
  taken: (record: SettingsEntryRecord) => boolean,
) =>
  Effect.forEach(
    sortAndDedupeBy(records.filter(taken), ({ settingsPath }) =>
      physicalDestinationIdentity(settingsPath),
    ),
    Effect.fnUntraced(function* ({ settingsPath, adapter, target }) {
      const fileRecords = recordsOfFile(records, settingsPath);
      const { observation } = yield* observeSettings(settingsPath);
      return planSettingsFile({
        settingsPath,
        adapter,
        target,
        selected: [],
        records: fileRecords.filter(taken),
        fileRecords,
        observation,
        force: false,
      });
    }),
  );

/**
 * The recorded hook entries that no sync plans and that their settings file still holds, or that it
 * may hold when Tack cannot read it: per reason and file, what a cleanup would take out. One cleanup
 * of them all is planned, so a copy that hooks of two reasons claim is reported for both.
 *
 * @param included - Whether a target is one the caller reports on.
 */
export const observeUnsyncedHookEntries = Effect.fnUntraced(function* (
  state: State,
  included: (target: SettingsEntryRecord["target"]) => boolean,
) {
  const records = (state.data.settingsEntries ?? []).filter(({ target }) => included(target));
  const reasonOf = (record: SettingsEntryRecord) => unsyncedReasonOf(state.data, record);
  const files = yield* planHookEntryRemoval(
    state.data.settingsEntries ?? [],
    (record) => included(record.target) && reasonOf(record) !== undefined,
  );
  return UnsyncedHookEntriesSchema.fields.reason.literals.flatMap((reason) =>
    files.flatMap((file): ReadonlyArray<UnsyncedHookEntries> => {
      const unreadable = unreadableConflictOf(file);
      const left = (
        unreadable === undefined
          ? file.actions.flatMap((action) =>
              action._tag === "entry-remove" ? [action.record] : [],
            )
          : recordsOfFile(records, file.settingsPath)
      ).filter((record) => reasonOf(record) === reason);
      const issue = unreadable === undefined ? {} : { issue: unreadable.issue };
      return left.slice(0, 1).map(({ settingsPath, adapter, target }) => ({
        settingsPath,
        adapter,
        target,
        hooks: sortAndDedupeStrings(left.map(({ resource }) => resource.name)),
        reason,
        ...issue,
      }));
    }),
  );
});

/**
 * Writes a settings file through a staged file beside the file it resolves to. A settings file that
 * is a symbolic link, as a dotfiles setup makes, is written where its links end, so every link
 * stays; a link whose target is missing is written where it points. A file keeps its permissions,
 * and one its owner made read-only is not written: renaming over it needs only its folder writable,
 * so its mode is checked first.
 */
const writeSettings = Effect.fnUntraced(function* (settingsPath: string, text: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const exists = yield* fileSystem.exists(settingsPath);
  const real =
    exists === true
      ? yield* fileSystem.realPath(settingsPath)
      : yield* fileSystem.readLink(settingsPath).pipe(
          Effect.map((target) => path.resolve(path.dirname(settingsPath), target)),
          Effect.orElseSucceed(() => settingsPath),
        );
  if (exists === true) yield* fileSystem.access(real, { writable: true });
  if (exists === false) yield* fileSystem.makeDirectory(path.dirname(real), { recursive: true });
  const mode = exists === true ? (yield* fileSystem.stat(real)).mode & 0o777 : undefined;
  // A sync applies under the state's writer lock, so no other Tack writes this name meanwhile.
  yield* writeFileStaged(real, text, mode);
});

/** The state with the entry records that applying the actions of `plans` leaves. */
export const withHookEntryRecords = (
  state: State,
  plans: ReadonlyArray<SettingsFilePlan>,
): State => ({
  ...state,
  data: {
    ...state.data,
    settingsEntries: plans.reduce(recordsAfter, state.data.settingsEntries ?? []),
  },
});

/**
 * Applies one settings file's plan: reads the file again, makes every removal then every
 * addition, writes it once, then records what it now owns. The file is written before the record,
 * so a crash between the two leaves entries that a later sync reports as foreign, never a record of
 * entries that are not there. A plan that only adopts or forgets changes nothing in the file, so it
 * is not written, and an absent file is not created.
 */
const applySettingsFile = (writer: StateCheckpointWriter, plan: SettingsFilePlan) =>
  Effect.gen(function* () {
    const { observation, text } = yield* observeSettings(plan.settingsPath);
    if (observation._tag === "unreadable")
      return {
        _tag: "failed",
        settingsPath: plan.settingsPath,
        issue: observation.issue,
      } satisfies SettingsFileApplication;
    const document = observation._tag === "document" ? observation.document : {};
    const after = documentAfter(
      document,
      plan.actions,
      recordsOfFile(writer.current().data.settingsEntries ?? [], plan.settingsPath),
    );
    const unchanged =
      observation._tag === "absent"
        ? Object.keys(after).length === 0
        : deepStrictEqual(document, after);
    if (unchanged === false) yield* writeSettings(plan.settingsPath, settingsText(after, text));
    yield* writer.checkpoint((state) =>
      Effect.succeed({ state: withHookEntryRecords(state, [plan]), value: undefined }),
    );
    return { _tag: "applied", settingsPath: plan.settingsPath } satisfies SettingsFileApplication;
  }).pipe(
    Effect.catchTag("PlatformError", () =>
      Effect.succeed({
        _tag: "failed",
        settingsPath: plan.settingsPath,
        issue: "cannot-write",
      } satisfies SettingsFileApplication),
    ),
  );

/** Applies the plan of every settings file that has an action, one file after the other. */
export const applyHookEntries = (
  writer: StateCheckpointWriter,
  plans: ReadonlyArray<SettingsFilePlan>,
) => Effect.forEach(plans.filter(hasActions), (plan) => applySettingsFile(writer, plan));
