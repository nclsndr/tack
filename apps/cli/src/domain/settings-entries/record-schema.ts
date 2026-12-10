import { Schema } from "effect";
import { hookSettingsPath } from "../adapters/adapter-layout.ts";
import { AdapterIdSchema } from "../adapters/adapter-schema.ts";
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
    record.settingsPath === hookSettingsPath(record.adapter, record.target)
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

/** Settings entry records, one per settings file and hook. */
export const SettingsEntryRecordsSchema = Schema.Array(SettingsEntryRecordSchema).check(
  Schema.makeFilter((records) =>
    new Set(records.map(settingsEntryRecordIdentity)).size === records.length
      ? []
      : ["Settings entry records must be unique by settings file and hook."],
  ),
);
