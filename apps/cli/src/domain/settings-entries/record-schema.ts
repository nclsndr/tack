import { compareCodeUnits } from "@tackup/definitions";
import { Schema } from "effect";
import { hookSettingsPath, sharedHookSettingsPath } from "../adapters/adapter-layout.ts";
import { AdapterIdSchema, type AdapterId } from "../adapters/adapter-schema.ts";
import { CanonicalPathSchema } from "../identity/identity-schema.ts";
import { physicalDestinationIdentity } from "../links/link-record-schema.ts";
import { ManagedLinkTargetSchema } from "../links/managed-link-schema.ts";
import { HookAddressSchema, resourceAddressIdentity } from "../sources/catalog-schema.ts";
import { HookEntriesSchema } from "./settings-document.ts";

/**
 * The record of the entries Tack wrote into one harness settings file for one hook: the file, the
 * adapter and target that place it, the hook, and each matcher group exactly as written. It is the
 * ownership evidence: Tack removes only a group the file still holds exactly as recorded, and
 * never touches anything else in the file.
 */
export const SettingsEntryRecordSchema = Schema.Struct({
  settingsPath: CanonicalPathSchema,
  adapter: AdapterIdSchema,
  target: ManagedLinkTargetSchema,
  resource: HookAddressSchema,
  entries: HookEntriesSchema,
}).check(
  Schema.makeFilter((record) =>
    // A project's hooks go to its shared hook file while its project hooks are on, and stay
    // recorded there after they are turned off, until a sync removes them.
    [
      hookSettingsPath(record.adapter, record.target),
      sharedHookSettingsPath(record.adapter, record.target),
    ].includes(record.settingsPath)
      ? []
      : [
          "A settings entry record's settings file must be where its adapter writes hooks for its target.",
        ],
  ),
);

/** The record of one hook's entries in one settings file. */
export type SettingsEntryRecord = typeof SettingsEntryRecordSchema.Type;

/** The identity of a record: its settings file and its hook. */
export const settingsEntryRecordIdentity = (
  record: Pick<SettingsEntryRecord, "settingsPath" | "resource">,
) =>
  `${physicalDestinationIdentity(record.settingsPath)}\u0000${resourceAddressIdentity(record.resource)}`;

/**
 * The hooks whose settings entries a removal leaves in one settings file, where they keep running:
 * the file, its adapter, and the hooks' names in code-unit order. `sharedFile` marks the user's own
 * hook file among those of a project's roots, whose entries the next sync of the user takes out.
 */
export const KeptHookEntriesSchema = Schema.Array(
  Schema.Struct({
    settingsPath: CanonicalPathSchema,
    adapter: AdapterIdSchema,
    hooks: Schema.Array(Schema.String).check(Schema.isMinLength(1)),
    sharedFile: Schema.optionalKey(Schema.Literal("user-file")),
  }),
);
/** The hooks whose settings entries stay, per settings file. */
export type KeptHookEntries = typeof KeptHookEntriesSchema.Type;

/**
 * The hooks of the records a removal leaves, per settings file in code-unit order: Tack keeps their
 * entries and records, and nothing removes them until a sync plans the file again.
 */
export const keptHookEntries = (
  records: ReadonlyArray<SettingsEntryRecord>,
  kept: (record: SettingsEntryRecord) => boolean,
): KeptHookEntries =>
  [
    ...records
      .filter(kept)
      .reduce(
        (files, record) =>
          files.set(record.settingsPath, {
            settingsPath: record.settingsPath,
            adapter: record.adapter,
            hooks: [...(files.get(record.settingsPath)?.hooks ?? []), record.resource.name],
          }),
        new Map<string, { settingsPath: string; adapter: AdapterId; hooks: Array<string> }>(),
      )
      .values(),
  ]
    .toSorted((left, right) => compareCodeUnits(left.settingsPath, right.settingsPath))
    .map((file) => ({ ...file, hooks: file.hooks.toSorted(compareCodeUnits) }));

/** Settings entry records, one per settings file and hook. */
export const SettingsEntryRecordsSchema = Schema.Array(SettingsEntryRecordSchema).check(
  Schema.makeFilter((records) =>
    new Set(records.map(settingsEntryRecordIdentity)).size === records.length
      ? []
      : ["Settings entry records must be unique by settings file and hook."],
  ),
);
