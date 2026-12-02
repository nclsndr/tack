import type { ExtensionImplementation } from "@tackup/definitions";
import { scriptCommands, type ScriptServices } from "./commands.ts";
import { scriptsSlots } from "./slots.ts";
import { typesCommand } from "./types-command.ts";

/** The scripts extension as the core loads it: its commands, `types` last, and its slots. */
const scriptsExtension = {
  id: "scripts",
  commands: (kit) => [...scriptCommands(kit), typesCommand(kit)],
  slots: scriptsSlots,
} satisfies ExtensionImplementation<"scripts", ScriptServices>;

export default scriptsExtension;
