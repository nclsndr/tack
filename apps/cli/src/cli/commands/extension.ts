import { defineCommand, extensionIds } from "@tackup/definitions";
import { Argument } from "effect/cli";
import {
  ExtensionChangeSchema,
  ExtensionListPayloadSchema,
} from "../../features/extensions/extensions.ts";

const extensionArgument = Argument.Literals("extension", extensionIds).pipe(
  Argument.withDescription(`Extension ID: ${extensionIds.join(", ")}`),
);

/** `tack extension`: every extension, whether it is enabled, and the package it needs. */
export const extensionList = defineCommand({
  tag: "extension-list",
  owner: "core",
  grammar: {},
  writes: "nothing",
  payloads: { result: ExtensionListPayloadSchema },
  help: {
    row: {
      group: "inspect",
      usage: "extension",
      summary: "list the extensions, which are on, and the package each needs",
    },
    description:
      "Switch the docs and scripts extensions on and off for this machine; bare `extension` lists them",
    examples: [{ command: "tack extension" }],
  },
});

/** `tack extension enable`: switch an extension on and link its skills. */
export const extensionEnable = defineCommand({
  tag: "extension-enable",
  owner: "core",
  grammar: { extension: extensionArgument },
  writes: "builtin-links",
  inverse: "extension-disable",
  payloads: { applied: ExtensionChangeSchema },
  help: {
    row: {
      group: "set-up",
      usage: "extension enable <extension>",
      summary: "switch an extension on for this machine and link its skills",
    },
    description:
      "Switch an extension on for this machine and link its built-in skills, at once and changing no other link. It refuses, naming the install command, when a package the extension needs is not installed beside Tack",
    examples: [{ command: "tack extension enable docs" }],
  },
});

/** `tack extension disable`: switch an extension off and unlink its skills; its data stays. */
export const extensionDisable = defineCommand({
  tag: "extension-disable",
  owner: "core",
  grammar: { extension: extensionArgument },
  writes: "builtin-links",
  inverse: "extension-enable",
  payloads: { applied: ExtensionChangeSchema },
  help: {
    row: {
      group: "maintain",
      usage: "extension disable <extension>",
      summary: "switch an extension off and unlink its skills; its data stays",
    },
    description:
      "Unlink an extension's built-in skills, then switch it off for this machine, at once and changing no other link. Its data and its other links stay, and enabling it again uses them",
    examples: [{ command: "tack extension disable docs" }],
  },
});
