import type { ExtensionImplementation } from "@tackup/definitions";
import { docsCommands, type DocsServices } from "./commands.ts";
import { docsSlots } from "./slots.ts";

/** The docs extension as the core loads it: its commands and its slots. */
const docsExtension = {
  id: "docs",
  commands: docsCommands,
  slots: docsSlots,
} satisfies ExtensionImplementation<"docs", DocsServices>;

export default docsExtension;
