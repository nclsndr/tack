import type {
  DocsHost,
  ExtensionId,
  ExtensionSlots as ExtensionSlotsWith,
  DocumentRule as DocumentRuleWith,
  ResourceRule as ResourceRuleWith,
  ScriptsHost,
} from "@tackup/definitions";
import type { FileSystem, Path } from "effect";
import type { Destination } from "../../services/destination.ts";
import type { Source } from "../sources/source.ts";
import type { StateStore } from "../../services/state-store.ts";

/** The core services an extension's slots may use, besides the extensions' own. */
export type SlotServices =
  | FileSystem.FileSystem
  | Path.Path
  | DocsHost
  | ScriptsHost
  | Destination
  | Source
  | StateStore;

/** What one extension contributes to the core's slots, over the services the core provides. */
export type ExtensionSlots<Id extends ExtensionId = ExtensionId> = ExtensionSlotsWith<
  Id,
  SlotServices
>;

/** A rule `tack source check` runs on each Markdown document it finds, as an extension contributes it. */
export type DocumentRule = DocumentRuleWith<SlotServices>;

/** A rule `tack source check` runs on each declared resource of a kind, as an extension contributes it. */
export type ResourceRule = ResourceRuleWith<SlotServices>;
