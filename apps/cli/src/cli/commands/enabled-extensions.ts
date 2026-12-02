import { type ExtensionId, extensionIds } from "@tackup/definitions";
import { Context } from "effect";

/**
 * The extensions enabled on this machine, which decide the commands the grammar, help and
 * completion hold. The host reads them from state before it parses; without a host, such as in a
 * parser test, every extension is enabled.
 */
export const EnabledExtensions = Context.Reference<ReadonlySet<ExtensionId>>(
  "tack/cli/cli/commands/enabled-extensions/EnabledExtensions",
  { defaultValue: () => new Set(extensionIds) },
);

/**
 * The refusal of a command or flag (`what`) of an extension that is off on this machine, naming
 * the command that turns it on.
 */
export const extensionOff = (extension: ExtensionId, what: string) => ({
  code: "extension-disabled" as const,
  message: `${what} belongs to the ${extension} extension, which is off on this machine. Run tack extension enable ${extension} to use it.`,
  next: [["tack", "extension", "enable", extension]],
});
