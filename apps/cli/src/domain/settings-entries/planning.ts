import { adapterDescriptor } from "../adapters/adapter.ts";
import type { AdapterId } from "../adapters/adapter-schema.ts";
import type { ManagedLinkTarget } from "../links/managed-link-schema.ts";
import { resourceAddressIdentity, type HookCatalogEntry } from "../sources/catalog-schema.ts";
import {
  sharedHookSettingsPath,
  targetHookFileIssue,
  type HookFile,
  type SharedHookFileIssue,
} from "../adapters/adapter-layout.ts";
import { namesHookFolder } from "./hook-folder.ts";
import type {
  SettingsEntryAction,
  SettingsEntryConflict,
  SettingsFilePlan,
  SkippedHook,
} from "./plan-schema.ts";
import { settingsEntryRecordIdentity, type SettingsEntryRecord } from "./record-schema.ts";
import { sortAndDedupeStrings } from "../identity/ordering.ts";
import { deepStrictEqual, isPlainObject } from "../identity/portable.ts";
import {
  editedHandlers,
  handlersOf,
  holdsBeyond,
  hookEntriesOf,
  withEntries,
  withoutHandlers,
  type HookEntry,
  type PlacedHandler,
  type SettingsDocument,
  type SettingsIssue,
} from "./settings-document.ts";

/** One selected hook, with the entries it writes. */
export type SelectedHook = {
  readonly resource: SettingsEntryRecord["resource"];
  readonly entries: SettingsEntryRecord["entries"];
  /** Present when its entries hold the path of its hook folder, which exists on this machine only. */
  readonly namesFolder?: true;
};

/** A hook of the catalog as a settings file's plan takes it. */
export const selectedHookOf = (hook: HookCatalogEntry): SelectedHook => ({
  resource: hook.address,
  entries: hookEntriesOf(hook),
  ...(namesHookFolder(hook.hooks) ? { namesFolder: true } : {}),
});

/** What Tack found at a settings file before planning it. */
export type SettingsObservation =
  | { readonly _tag: "absent" }
  | { readonly _tag: "document"; readonly document: SettingsDocument }
  | { readonly _tag: "unreadable"; readonly issue: SettingsIssue };

/** Everything that decides one settings file's plan. */
export type SettingsFileInput = {
  readonly settingsPath: string;
  readonly adapter: AdapterId;
  readonly target: ManagedLinkTarget;
  /** The hooks the target's namespace selects, of the sources this sync covers. */
  readonly selected: ReadonlyArray<SelectedHook>;
  /** Tack's records of this file, of the sources this sync covers. */
  readonly records: ReadonlyArray<SettingsEntryRecord>;
  /** Every record Tack has of this file, of any source: the file holds groups for each. */
  readonly fileRecords: ReadonlyArray<SettingsEntryRecord>;
  /** The hook events the harness runs, or every event when undefined. */
  readonly events?: ReadonlyArray<string>;
  /**
   * The handler types the harness runs, each with the keys it runs, or Claude Code's whole format
   * when undefined.
   */
  readonly handlers?: Readonly<Record<string, ReadonlyArray<string>>>;
  readonly observation: SettingsObservation;
  /** Why the file, a project's shared hook file, takes none of the selected hooks. */
  readonly sharedFile?: SharedHookFileIssue;
  /** Write again a selected hook's groups that were changed, and adopt identical ones. */
  readonly force: boolean;
};

/** The distinct values, in the order they first come. */
const distinct = (values: ReadonlyArray<string>) => [...new Set(values)];

/**
 * What of a hook the harness would not run as written: the events it never runs, the handler types
 * it does not run, and the keys of a handler it runs that it does not take. Each is empty for a
 * harness that runs all of Claude Code's format.
 */
const unrunParts = (
  hook: Pick<SelectedHook, "entries">,
  input: Pick<SettingsFileInput, "events" | "handlers">,
): Pick<SkippedHook, "events" | "handlerTypes" | "handlerKeys"> => {
  // A map, not the record: a handler's type such as `constructor` must not find an inherited member.
  const runs = input.handlers === undefined ? undefined : new Map(Object.entries(input.handlers));
  const handlers = handlersOf(hook.entries).map(({ handler }: { readonly handler: unknown }) =>
    isPlainObject(handler)
      ? { type: String(handler["type"]), keys: Object.keys(handler) }
      : { type: String(undefined), keys: [] },
  );
  return {
    events: distinct(hook.entries.map(({ event }) => event)).filter(
      (event) => input.events !== undefined && input.events.includes(event) === false,
    ),
    handlerTypes:
      runs === undefined
        ? []
        : distinct(handlers.map(({ type }) => type)).filter((type) => runs.has(type) === false),
    handlerKeys: distinct(
      handlers.flatMap(({ type, keys }) => {
        const kept = runs?.get(type);
        return kept === undefined ? [] : keys.filter((key) => kept.includes(key) === false);
      }),
    ),
  };
};

/** Whether the harness runs every part of a hook as written. */
const runsWhole = (parts: Pick<SkippedHook, "events" | "handlerTypes" | "handlerKeys">) =>
  parts.events.length + parts.handlerTypes.length + parts.handlerKeys.length === 0;

/**
 * Whether a settings file is a shared hook file that must not take a hook, as the hook names its
 * hook folder: a team may commit the file, and the path exists on this machine only.
 */
export const keepsHookFolderOut = (
  { settingsPath, adapter, target }: HookFile,
  hook: Pick<SelectedHook, "namesFolder">,
) => hook.namesFolder === true && settingsPath === sharedHookSettingsPath(adapter, target);

/** Why {@link keepsHookFolderOut} keeps a hook out of a file, after the name of its adapter. */
export const hookFolderKeptOut =
  "reads this project's hooks from a file your team may commit, and this hook holds the path of its folder on this machine: pick it with --user instead";

/** Why a shared hook file takes none of a project's hooks, after the name of its adapter. */
export const sharedFileKeptOut: Readonly<Record<SharedHookFileIssue, string>> = {
  "user-file":
    "reads your own hooks from this project's root at your home folder, so Tack writes none of the project's there: pick it with --user instead",
  "home-unknown":
    "may read your own hooks from this project's root, which Tack cannot tell without your home folder: set HOME to an absolute path, then sync again",
};

/** The events and handlers an adapter's harness runs, as a settings file's plan takes them. */
export const harnessRuns = (adapter: AdapterId): Pick<SettingsFileInput, "events" | "handlers"> => {
  const { hookEvents, hookHandlers } = adapterDescriptor(adapter);
  return {
    ...(hookEvents === undefined ? {} : { events: hookEvents }),
    ...(hookHandlers === undefined ? {} : { handlers: hookHandlers }),
  };
};

/**
 * Whether an adapter's harness runs every part of a hook as written, so the adapter gets it: a hook
 * goes to a harness whole or not at all.
 */
export const adapterRunsHook = (adapter: AdapterId, hook: Pick<SelectedHook, "entries">) =>
  runsWhole(unrunParts(hook, harnessRuns(adapter)));

/**
 * Why a settings file does not get a selected hook, or undefined when it gets it whole. A hook goes
 * to a harness whole or not at all: part of it would run another hook than written.
 */
const skippedHookOf = (
  hook: SelectedHook,
  file: HookFile & Pick<SettingsFileInput, "events" | "handlers" | "sharedFile">,
): SkippedHook | undefined => {
  const unrun = unrunParts(hook, file);
  const { sharedFile } = file;
  const keptOut = sharedFile === undefined && keepsHookFolderOut(file, hook);
  return runsWhole(unrun) && keptOut === false && sharedFile === undefined
    ? undefined
    : {
        resource: hook.resource,
        ...unrun,
        ...(keptOut ? { hookFolder: true } : {}),
        ...(sharedFile === undefined ? {} : { sharedFile }),
      };
};

/**
 * Whether a settings file still holds a hook its plan skips. While the home folder is unknown, a sync
 * writes no hook into a shared hook file and takes none out, so a hook Tack recorded there stays.
 */
export const holdsSkippedHook = (
  skipped: SkippedHook,
  file: HookFile,
  records: ReadonlyArray<SettingsEntryRecord>,
) =>
  skipped.sharedFile === "home-unknown" &&
  records.some(
    ({ adapter, resource, settingsPath }) =>
      adapter === file.adapter &&
      settingsPath === file.settingsPath &&
      resourceAddressIdentity(resource) === resourceAddressIdentity(skipped.resource),
  );

/** Whether a settings file holds a selected hook once a sync applied, as the file's plan decides. */
export const settingsFileHoldsHook = (
  hook: SelectedHook,
  file: HookFile,
  {
    home,
    records,
  }: {
    /** The operator's canonical home folder, or undefined when unknown. */
    readonly home: string | undefined;
    readonly records: ReadonlyArray<SettingsEntryRecord>;
  },
) => {
  const sharedFile = targetHookFileIssue(file, home);
  const skipped = skippedHookOf(hook, {
    ...file,
    ...harnessRuns(file.adapter),
    ...(sharedFile === undefined ? {} : { sharedFile }),
  });
  return skipped === undefined || holdsSkippedHook(skipped, file, records);
};

/** The handlers Tack's records say it wrote. */
const recordedHandlers = (records: ReadonlyArray<SettingsEntryRecord>) =>
  records.flatMap((record) => handlersOf(record.entries));

type Decision = {
  readonly action?: SettingsEntryAction;
  readonly conflict?: SettingsEntryConflict;
};

/**
 * What a selected hook Tack has no record of needs: its groups written when the file holds none of
 * its handlers beyond Tack's own, adopted with --force when it holds them all, else a conflict.
 */
const decideUnrecorded = (
  hook: SelectedHook,
  document: SettingsDocument,
  input: SettingsFileInput,
): Decision => {
  const owned = recordedHandlers(input.fileRecords);
  // A copy beyond those Tack's records account for is one that someone else wrote.
  const unowned = handlersOf(hook.entries).map((placed) => holdsBeyond(document, owned, placed));
  if (unowned.every((held) => held === false))
    return { action: { _tag: "entry-add", resource: hook.resource, entries: hook.entries } };
  return input.force === true && unowned.every((held) => held === true)
    ? { action: { _tag: "entry-adopt", resource: hook.resource, entries: hook.entries } }
    : { conflict: { _tag: "settings-entry-foreign", resource: hook.resource } };
};

/**
 * What a selected hook Tack has a record of needs: nothing, its groups replaced, or a conflict. A
 * recorded handler the file no longer holds is drift, and one copy is enough for every hook that
 * wants it; `--force` writes the hook's groups again in place of each edited copy it can tell apart,
 * and beside the others. None of the `owned` handlers is an edited copy.
 */
const decideRecorded = (
  hook: SelectedHook,
  record: SettingsEntryRecord,
  document: SettingsDocument,
  owned: ReadonlyArray<PlacedHandler>,
  force: boolean,
): Decision => {
  const { missing, replaces, ambiguous, beside } = editedHandlers(
    document,
    record.entries,
    owned,
    [],
  );
  if (missing.length > 0)
    return force === true
      ? {
          action: {
            _tag: "entry-replace",
            record,
            entries: hook.entries,
            replaces,
            ambiguous,
            beside,
          },
        }
      : { conflict: { _tag: "settings-entry-drift", record, entries: hook.entries, missing } };
  return deepStrictEqual(record.entries, hook.entries)
    ? {}
    : {
        action: {
          _tag: "entry-replace",
          record,
          entries: hook.entries,
          replaces: [],
          ambiguous: [],
          beside: [],
        },
      };
};

/**
 * What a record of a hook no longer selected needs: the handlers the file still holds as recorded
 * removed, a changed one left as the operator's, or only its record forgotten when none is left. A
 * copy that a hook that stays claims is that hook's, never this one's. The record is forgotten as
 * `changed` when the file holds an edited copy of one, which keeps running, or as `absent` when
 * nothing of it is left.
 */
const decideDeselected = (
  record: SettingsEntryRecord,
  document: SettingsDocument,
  owned: ReadonlyArray<PlacedHandler>,
  claimed: ReadonlyArray<PlacedHandler>,
): SettingsEntryAction => {
  const { missing, replaces } = editedHandlers(document, record.entries, owned, claimed);
  if (missing.length < handlersOf(record.entries).length)
    return { _tag: "entry-remove", record, left: replaces };
  return replaces.length === 0
    ? { _tag: "entry-retire", record, reason: "absent", left: [] }
    : { _tag: "entry-retire", record, reason: "changed", left: replaces };
};

/** The handlers of the hooks that a file's actions adopt. */
const adoptedHandlers = (actions: ReadonlyArray<SettingsEntryAction>) =>
  actions.flatMap((action) => (action._tag === "entry-adopt" ? handlersOf(action.entries) : []));

/** The actions among decisions. */
const actionsOf = (decisions: ReadonlyArray<Decision>) =>
  decisions.flatMap(({ action }) => (action === undefined ? [] : [action]));

/**
 * The handlers the file holds for hooks that a file's actions leave there: those of each record no
 * action concerns, and of each hook an action adopts. A removal never takes a copy they account for.
 */
const claimedHandlers = (
  records: ReadonlyArray<SettingsEntryRecord>,
  actions: ReadonlyArray<SettingsEntryAction>,
): ReadonlyArray<PlacedHandler> => {
  const concerned = new Set(
    actions.map((action) => resourceAddressIdentity(actionResource(action))),
  );
  return [
    ...recordedHandlers(
      records.filter(({ resource }) => concerned.has(resourceAddressIdentity(resource)) === false),
    ),
    ...adoptedHandlers(actions),
  ];
};

/**
 * Plans one settings file: what each selected hook and each record of a hook no longer selected
 * needs. A file Tack cannot read gets one conflict and no action, so nothing in it is touched.
 */
export const planSettingsFile = (input: SettingsFileInput): SettingsFilePlan => {
  const base = { settingsPath: input.settingsPath, adapter: input.adapter, target: input.target };
  if (input.observation._tag === "unreadable")
    return {
      ...base,
      actions: [],
      conflicts: [
        {
          _tag: "settings-file-unreadable",
          issue: input.observation.issue,
          hooks: sortAndDedupeStrings(input.records.map(({ resource }) => resource.name)),
        },
      ],
      skipped: [],
    };
  const document = input.observation._tag === "document" ? input.observation.document : {};
  const checked = input.selected.map((hook) => ({ hook, skip: skippedHookOf(hook, input) }));
  const skipped = checked.flatMap(({ skip }) => (skip === undefined ? [] : [skip]));
  const runnable = checked.flatMap(({ hook, skip }) => (skip === undefined ? [hook] : []));
  const recordOf = new Map(
    input.records.map((record) => [resourceAddressIdentity(record.resource), record]),
  );
  const selected = new Set(runnable.map((hook) => resourceAddressIdentity(hook.resource)));
  const hooks = runnable.map((hook) => {
    const record = recordOf.get(resourceAddressIdentity(hook.resource));
    return record === undefined
      ? { decision: decideUnrecorded(hook, document, input) }
      : { hook, record };
  });
  // A handler that is exactly one of a hook adopted here is that hook's, never another's edited copy.
  const owned = [
    ...recordedHandlers(input.fileRecords),
    ...adoptedHandlers(
      actionsOf(hooks.flatMap((each) => ("decision" in each ? [each.decision] : []))),
    ),
  ];
  const decisions = hooks.map((each) =>
    "decision" in each
      ? each.decision
      : decideRecorded(each.hook, each.record, document, owned, input.force),
  );
  const selectedActions = actionsOf(decisions);
  // Each record, not each hook: two spellings of one file's path may each hold a record of a hook.
  const deselected = input.records.filter(
    ({ resource }) => selected.has(resourceAddressIdentity(resource)) === false,
  );
  const leaving = new Set(deselected.map(({ resource }) => resourceAddressIdentity(resource)));
  // An edited copy that this plan replaces for a selected hook goes, so no leaving hook leaves it.
  const replaced = selectedActions.flatMap((action) =>
    action._tag === "entry-replace" ? action.replaces : [],
  );
  // Each deselected record gets an action below, so applying the plan finds these same claims.
  const claimed = claimedHandlers(
    input.fileRecords.filter(
      ({ resource }) => leaving.has(resourceAddressIdentity(resource)) === false,
    ),
    selectedActions,
  );
  return {
    ...base,
    actions: [
      ...selectedActions,
      ...deselected.map((record) =>
        decideDeselected(record, document, [...owned, ...replaced], claimed),
      ),
    ],
    conflicts: decisions.flatMap(({ conflict }) => (conflict === undefined ? [] : [conflict])),
    skipped,
  };
};

/** The conflict of a file Tack cannot read, which stops its whole plan, or undefined when it can. */
export const unreadableConflictOf = ({ conflicts }: Pick<SettingsFilePlan, "conflicts">) =>
  conflicts.find(
    (conflict): conflict is Extract<SettingsEntryConflict, { _tag: "settings-file-unreadable" }> =>
      conflict._tag === "settings-file-unreadable",
  );

/** The handlers an action takes out of the file: its recorded ones, and the edited copies it replaces. */
const removedBy = (action: SettingsEntryAction): ReadonlyArray<PlacedHandler> => {
  switch (action._tag) {
    case "entry-remove":
      return handlersOf(action.record.entries);
    case "entry-replace":
      return [...handlersOf(action.record.entries), ...action.replaces];
    case "entry-add":
    case "entry-adopt":
    case "entry-retire":
      return [];
    // Coverage skip: the exhaustive never guard cannot run for a well-typed action.
    /* v8 ignore next -- @preserve */
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
};

/** The entries an action writes into the file. */
const addedBy = (action: SettingsEntryAction): ReadonlyArray<HookEntry> =>
  action._tag === "entry-add" || action._tag === "entry-replace" ? action.entries : [];

/**
 * The document after a file's actions: every removal first, then every addition. A removal leaves
 * the copies that the hooks of the file's other `records` claim.
 */
export const documentAfter = (
  document: SettingsDocument,
  actions: ReadonlyArray<SettingsEntryAction>,
  records: ReadonlyArray<SettingsEntryRecord>,
): SettingsDocument =>
  withEntries(
    withoutHandlers(document, actions.flatMap(removedBy), claimedHandlers(records, actions)),
    actions.flatMap(addedBy),
  );

/** The record an action leaves for its hook in its file, or none. */
const recordAfter = (
  plan: SettingsFilePlan,
  action: SettingsEntryAction,
): SettingsEntryRecord | undefined => {
  switch (action._tag) {
    case "entry-add":
    case "entry-adopt":
      return {
        settingsPath: plan.settingsPath,
        adapter: plan.adapter,
        target: plan.target,
        resource: action.resource,
        entries: action.entries,
      };
    case "entry-replace":
      return { ...action.record, entries: action.entries };
    case "entry-remove":
    case "entry-retire":
      return undefined;
    // Coverage skip: the exhaustive never guard cannot run for a well-typed action.
    /* v8 ignore next -- @preserve */
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
};

/** The hook an action concerns, which identifies its record in its file. */
export const actionResource = (action: SettingsEntryAction) =>
  "record" in action ? action.record.resource : action.resource;

/**
 * The entry records after applying a file's actions: each action's hook gets the record it leaves,
 * or loses its record, which may spell the file's path another way than the plan. Every other record
 * stays as it was.
 */
export const recordsAfter = (
  records: ReadonlyArray<SettingsEntryRecord>,
  plan: SettingsFilePlan,
): ReadonlyArray<SettingsEntryRecord> => {
  const touched = new Set(
    plan.actions.map((action) =>
      settingsEntryRecordIdentity(
        "record" in action
          ? action.record
          : { settingsPath: plan.settingsPath, resource: action.resource },
      ),
    ),
  );
  return [
    ...records.filter((record) => touched.has(settingsEntryRecordIdentity(record)) === false),
    ...plan.actions.flatMap((action) => {
      const record = recordAfter(plan, action);
      return record === undefined ? [] : [record];
    }),
  ];
};
