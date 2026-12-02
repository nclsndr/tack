import type {
  DocsHost,
  ExtensionId,
  ExtensionSlots as ExtensionSlotsWith,
  PageRule as PageRuleWith,
  ScriptsHost,
} from "@tackup/definitions";
import type { FileSystem, Path } from "effect";
import type { Destination } from "../../services/destination.ts";
import type { RunHistory } from "@tackup/extension-scripts/services/execution-platform";
import type { ReaderCorpus } from "@tackup/extension-docs/services/reader-corpus";
import type { Source } from "../sources/source.ts";
import type { StateStore } from "../../services/state-store.ts";

/** The services an extension's slots may use, which the core provides to every slot it calls. */
export type SlotServices =
  | ReaderCorpus
  | FileSystem.FileSystem
  | Path.Path
  | DocsHost
  | ScriptsHost
  | Destination
  | RunHistory
  | Source
  | StateStore;

/** What one extension contributes to the core's slots, over the services the core provides. */
export type ExtensionSlots<Id extends ExtensionId = ExtensionId> = ExtensionSlotsWith<
  Id,
  SlotServices
>;

/** A rule `tack check` runs on each Markdown page it finds, as an extension contributes it. */
export type PageRule = PageRuleWith<SlotServices>;
