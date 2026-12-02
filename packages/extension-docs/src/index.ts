import type { ExtensionImplementation } from "@tackup/definitions";
import { Effect } from "effect";
import { docsCommands, type DocsServices } from "./commands.ts";
import { attachDocs, detachDocs } from "./docs.ts";
import { docsSlots } from "./slots.ts";

/** The docs extension as the core loads it: its commands, its slots, and its explorer changes. */
const docsExtension = {
  id: "docs",
  commands: docsCommands,
  slots: docsSlots,
  explorer: {
    attach: (state, projectName, reference) =>
      attachDocs(state, { projectName }, { reference }).pipe(Effect.asVoid),
    detach: (state, projectName, reference) =>
      detachDocs(state, { projectName }, { reference }).pipe(Effect.asVoid),
  },
} satisfies ExtensionImplementation<"docs", DocsServices>;

export default docsExtension;
