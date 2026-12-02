import { defineCommand, extensionIds } from "@tackup/definitions";
import { Argument } from "effect/cli";
import {
  ExtensionChangeSchema,
  ExtensionListPayloadSchema,
} from "../../features/extensions/extensions.ts";

/** One or more extensions, whatever their order and however often each is named. */
const extensionArgument = Argument.Literals("extension", extensionIds).pipe(
  Argument.withDescription(`Extension ID: ${extensionIds.join(", ")}; repeatable`),
  Argument.atLeast(1),
  Argument.map((named) => extensionIds.filter((id) => named.includes(id))),
);

/** `tack extension`: every extension, whether it is enabled, what it needs and what it brings. */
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
      summary: "list the extensions, which are on, and what each needs and brings",
    },
    description:
      "Switch the docs and scripts extensions on and off for this machine; bare `extension` lists them, the package each needs, the registered sources that need it, and its commands and skills",
    examples: [{ command: "tack extension" }],
  },
});

/** `tack extension enable`: switch extensions on and link their skills. */
export const extensionEnable = defineCommand({
  tag: "extension-enable",
  owner: "core",
  grammar: { extensions: extensionArgument },
  operands: { extension: "extensions" },
  writes: "builtin-links",
  userTarget: "always",
  inverse: "extension-disable",
  payloads: { applied: ExtensionChangeSchema },
  help: {
    row: {
      group: "set-up",
      usage: "extension enable <extension...>",
      summary: "switch extensions on for this machine and link their skills",
    },
    description:
      "Switch one or more extensions on for this machine and link their built-in skills, at once and changing no other link. It refuses, naming the install command and switching none, when a package one of them needs is not installed beside Tack",
    examples: [
      { command: "tack extension enable docs" },
      { command: "tack extension enable docs scripts" },
    ],
  },
});

/** `tack extension disable`: switch extensions off and unlink their skills; their data stays. */
export const extensionDisable = defineCommand({
  tag: "extension-disable",
  owner: "core",
  grammar: { extensions: extensionArgument },
  operands: { extension: "extensions" },
  writes: "builtin-links",
  userTarget: "always",
  inverse: "extension-enable",
  payloads: { applied: ExtensionChangeSchema },
  help: {
    row: {
      group: "maintain",
      usage: "extension disable <extension...>",
      summary: "switch extensions off and unlink their skills; their data stays",
    },
    description:
      "Unlink the built-in skills of one or more extensions, then switch them off for this machine, at once and changing no other link. Their data and their other links stay, and enabling them again uses them",
    examples: [{ command: "tack extension disable docs" }],
  },
});
