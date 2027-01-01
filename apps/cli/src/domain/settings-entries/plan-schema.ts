import { Schema } from "effect";
import { sharedHookFileIssues } from "../adapters/adapter-layout.ts";
import { AdapterIdSchema } from "../adapters/adapter-schema.ts";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import { ManagedLinkTargetSchema } from "../links/managed-link-schema.ts";
import { HookAddressSchema } from "../sources/catalog-schema.ts";
import { SettingsEntryRecordSchema } from "./record-schema.ts";
import {
  HookEntriesSchema,
  PlacedHandlerSchema,
  SettingsIssueSchema,
} from "./settings-document.ts";

/**
 * One change to one hook's settings entries in one settings file:
 *
 * - `entry-add` writes a selected hook's matcher groups, which the file does not hold yet.
 * - `entry-adopt` records as Tack's a selected hook's groups that the file already holds exactly,
 *   and writes nothing; only `sync --force` adopts.
 * - `entry-remove` removes the handlers of a hook no longer selected that the file still holds as
 *   recorded, and forgets its record. A changed handler is no longer Tack's, so it stays: `left`
 *   lists the edited copies the file holds, which keep running.
 * - `entry-replace` removes the recorded handlers the file still holds and writes the hook's current
 *   groups: its source changed them, or `sync --force` writes again the groups someone changed.
 *   `replaces` lists the edited copy of each changed handler, which it removes too; `ambiguous`
 *   lists each changed handler with several possible copies, which all stay, so its group is
 *   written beside them; `beside` lists the handlers in a changed handler's place that Tack never
 *   wrote, which stay too.
 * - `entry-retire` forgets the record of a hook no longer selected when the file holds none of its
 *   handlers as recorded any more, and leaves the file as it is. They are `absent`, or `changed`
 *   when the file holds an edited copy of one: `left` lists those, which keep running.
 *
 * Several hooks may record equal handlers. A removal never takes a copy that the record of a hook
 * that stays claims, so a hook whose every copy left is claimed is retired.
 */
const SettingsEntryActionSchema = Schema.Union([
  Schema.TaggedStruct("entry-add", { resource: HookAddressSchema, entries: HookEntriesSchema }),
  Schema.TaggedStruct("entry-adopt", { resource: HookAddressSchema, entries: HookEntriesSchema }),
  Schema.TaggedStruct("entry-remove", {
    record: SettingsEntryRecordSchema,
    left: Schema.Array(PlacedHandlerSchema),
  }),
  Schema.TaggedStruct("entry-replace", {
    record: SettingsEntryRecordSchema,
    entries: HookEntriesSchema,
    replaces: Schema.Array(PlacedHandlerSchema),
    ambiguous: Schema.Array(PlacedHandlerSchema),
    beside: Schema.Array(PlacedHandlerSchema),
  }),
  Schema.TaggedStruct("entry-retire", {
    record: SettingsEntryRecordSchema,
    reason: Schema.Literals(["absent", "changed"]),
    left: Schema.Array(PlacedHandlerSchema),
  }),
]);
export type SettingsEntryAction = typeof SettingsEntryActionSchema.Type;

/**
 * What keeps Tack from changing one hook's settings entries, or a whole settings file:
 *
 * - `settings-entry-drift`: a selected hook whose recorded groups the file no longer holds exactly,
 *   so someone changed or removed them: `missing` lists each recorded handler the file no longer
 *   holds. Tack keeps them; `sync --force` writes the hook's again.
 * - `settings-entry-foreign`: a selected hook Tack has no record of, one of whose groups the file
 *   already holds beyond Tack's own records. It is delivered already, by hand, by another tool or
 *   by Tack on another machine, and stays theirs; `sync --force` adopts it when every group matches.
 * - `settings-file-unreadable`: the file has the `issue`, so Tack writes nothing to it, and the
 *   entries of each of the `hooks` recorded there stay.
 */
const SettingsEntryConflictSchema = Schema.Union([
  Schema.TaggedStruct("settings-entry-drift", {
    record: SettingsEntryRecordSchema,
    entries: HookEntriesSchema,
    missing: Schema.Array(PlacedHandlerSchema).check(Schema.isMinLength(1)),
  }),
  Schema.TaggedStruct("settings-entry-foreign", { resource: HookAddressSchema }),
  Schema.TaggedStruct("settings-file-unreadable", {
    issue: SettingsIssueSchema,
    hooks: Schema.Array(Schema.String),
  }),
]);
export type SettingsEntryConflict = typeof SettingsEntryConflictSchema.Type;

/**
 * A selected hook the harness does not get, as it cannot run it whole: the `events` it names that
 * the harness never runs, the `handlerTypes` it uses that the harness does not run, and the
 * `handlerKeys` of a handler it runs that it does not take; or, as `hookFolder`, that it names its
 * hook folder, a path of this machine, and the file is a shared hook file, which a team may commit;
 * or, as `sharedFile`, that the shared hook file is the user's own or may be, as the home folder is
 * unknown. At least one holds.
 */
const SkippedHookSchema = Schema.Struct({
  resource: HookAddressSchema,
  events: Schema.Array(Schema.String),
  handlerTypes: Schema.Array(Schema.String),
  handlerKeys: Schema.Array(Schema.String),
  hookFolder: Schema.optionalKey(Schema.Literal(true)),
  sharedFile: Schema.optionalKey(Schema.Literals(sharedHookFileIssues)),
});
/** A selected hook the harness does not get, with the reason. */
export type SkippedHook = typeof SkippedHookSchema.Type;

/**
 * Hook entries Tack recorded in one settings file that no sync plans, so nothing but a cleanup takes
 * them out while the file holds them:
 *
 * - `root-handed-off`: their root left its project, and Tack owes their removal.
 * - `root-unregistered`: no registered project holds their root, as after `project remove`.
 * - `adapter-disabled`: their adapter is not enabled.
 *
 * `issue` is why Tack cannot read the file; absent when it can.
 */
export const UnsyncedHookEntriesSchema = Schema.Struct({
  settingsPath: CanonicalPathSchema,
  adapter: AdapterIdSchema,
  target: ManagedLinkTargetSchema,
  hooks: Schema.Array(Schema.String).check(Schema.isMinLength(1)),
  reason: Schema.Literals(["root-handed-off", "root-unregistered", "adapter-disabled"]),
  issue: Schema.optionalKey(SettingsIssueSchema),
});
/** Recorded hook entries of one settings file that no sync plans. */
export type UnsyncedHookEntries = typeof UnsyncedHookEntriesSchema.Type;

/** The plan for one settings file of one adapter and target. */
export const SettingsFilePlanSchema = Schema.Struct({
  settingsPath: CanonicalPathSchema,
  adapter: AdapterIdSchema,
  target: ManagedLinkTargetSchema,
  actions: Schema.Array(SettingsEntryActionSchema),
  conflicts: Schema.Array(SettingsEntryConflictSchema),
  /** Selected hooks the harness does not get, as it cannot run them whole. */
  skipped: Schema.Array(SkippedHookSchema),
  /**
   * The project's hooks that Tack recorded in a shared hook file it may not change, as `sharedFile`
   * says, and that no longer belong there: their entries stay, and keep running.
   */
  staying: Schema.optionalKey(
    Schema.Struct({
      sharedFile: Schema.Literals(sharedHookFileIssues),
      resources: Schema.Array(HookAddressSchema).check(Schema.isMinLength(1)),
    }),
  ),
});
export type SettingsFilePlan = typeof SettingsFilePlanSchema.Type;

/**
 * What applying one settings file's plan did: `applied`, or `failed` and left unchanged, with the
 * file's issue when it was read again, or `cannot-write` when the write failed. The file and its
 * target name the plan, as two targets may each have a plan for one file.
 */
export const SettingsFileApplicationSchema = Schema.Union([
  Schema.TaggedStruct("applied", {
    settingsPath: CanonicalPathSchema,
    target: ManagedLinkTargetSchema,
  }),
  Schema.TaggedStruct("failed", {
    settingsPath: CanonicalPathSchema,
    target: ManagedLinkTargetSchema,
    issue: Schema.Union([SettingsIssueSchema, Schema.Literal("cannot-write")]),
  }),
]);
export type SettingsFileApplication = typeof SettingsFileApplicationSchema.Type;
