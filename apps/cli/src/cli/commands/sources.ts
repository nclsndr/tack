import { defineCommand, type HelpRow, previewApply, optionalStringFlag } from "@tackup/definitions";
import { Effect, Schema } from "effect";
import { Argument } from "effect/cli";
import { SourceListPayloadSchema } from "../../features/imports/import-display.ts";
import {
  SourceRemovalPlanSchema,
  SourceRemovalResultSchema,
} from "../../features/removal/source-removal.ts";
import { SourceScaffoldPlanSchema } from "../../features/sources/source-scaffold.ts";
import {
  SourceRegistrationPayloadSchema,
  SourceRegistrationPlanSchema,
  SourceRelocationPayloadSchema,
} from "../../features/sources/source.ts";
import { cleanupDetailsFlag } from "./flag-utils.ts";
import { registeredListRow } from "./help-rows.ts";

const sourcePathArgument = Argument.String("source-path").pipe(
  Argument.withDescription("The folder that holds the source's tack.yaml"),
);

/** The row `source remove` and `project remove` share. */
export const removeRow: HelpRow = {
  group: "maintain",
  usage: "source remove <source> | project remove <name>",
  summary: "unregister a source or project, its links and picks",
};

/** `tack source`: every registered source, its health and what each declaration contributes. */
export const sourceList = defineCommand({
  tag: "source-list",
  owner: "core",
  grammar: {},
  writes: "nothing",
  payloads: { result: SourceListPayloadSchema },
  help: {
    row: registeredListRow,
    description:
      "Register, check, relocate and remove sources; bare, list every registered source with its health and what each declaration contributes. Name a source by its folder path, registration ID or label",
    examples: [{ command: "tack source" }],
  },
});

/** `tack source add`: preview registering a source, and writing its tack.yaml from `--config`. */
export const sourceAdd = defineCommand({
  tag: "source-add",
  owner: "core",
  grammar: {
    sourcePath: sourcePathArgument,
    config: optionalStringFlag(
      "config",
      "Write a new tack.yaml from this JSON declaration, or - to read it from standard input; tack guide tack-yaml lists every key",
    ),
    ...previewApply,
  },
  decode: ({ sourcePath, apply, config }) =>
    Effect.succeed({ sourcePath, apply, ...(config === undefined ? {} : { config }) }),
  operands: { "source-path": "directories" },
  writes: "files",
  userTarget: "always",
  payloads: {
    // A preview registers a source or scaffolds its tack.yaml; an application publishes the
    // scaffold it wrote, if any, beside the registration.
    plan: Schema.Union([SourceRegistrationPlanSchema, SourceScaffoldPlanSchema]),
    applied: SourceRegistrationPayloadSchema,
  },
  help: {
    row: {
      group: "set-up",
      usage: "source add <path>",
      summary: "preview registering a source, and any tack.yaml it needs; --apply writes",
    },
    description:
      "Preview registering a source folder, what it holds, its name and the links it makes; --apply registers it, then links its resources in every project and for the user. A folder without a tack.yaml takes its declaration as JSON from --config: source add checks it as tack source check would, previews the tack.yaml, and --apply writes it, never over an existing one, then registers and links the source",
    examples: [
      { command: "tack source add ~/code/agent-setup --apply" },
      {
        command: `tack source add ~/skills --config '{"name":"skills","skills":[{"path":"."}]}'`,
      },
    ],
  },
});

/** `tack source relocate`: point a registered source at a new directory. */
export const sourceRelocate = defineCommand({
  tag: "source-relocate",
  owner: "core",
  grammar: {
    source: Argument.String("source").pipe(
      Argument.withDescription(
        "Its label, registration ID or old folder path; a source that is gone has no label",
      ),
    ),
    sourcePath: sourcePathArgument,
  },
  operands: { source: "source-targets", "source-path": "directories" },
  writes: "intent",
  payloads: { applied: SourceRelocationPayloadSchema },
  help: {
    row: {
      group: "maintain",
      usage: "source relocate <source> <path>",
      summary: "point a registered source at a new folder",
    },
    description: "Point a registered source at a new directory, keeping its registration ID",
    examples: [{ command: "tack source relocate ~/old/agent-setup ~/code/agent-setup" }],
  },
});

/** `tack source remove`: preview removing a registered source and everything it delivered. */
export const sourceRemove = defineCommand({
  tag: "source-remove",
  owner: "core",
  grammar: {
    source: Argument.String("source").pipe(
      Argument.withDescription(
        "Its label, registration ID or folder path; a source that is gone has no label",
      ),
    ),
    ...previewApply,
    details: cleanupDetailsFlag,
  },
  operands: { source: "source-targets" },
  writes: "files",
  payloads: { plan: SourceRemovalPlanSchema, applied: SourceRemovalResultSchema },
  help: {
    row: removeRow,
    description:
      "Preview removing a source's links, its picks and attachments in every namespace and the fixed applications of its profiles; --apply removes them, then the registration. Its folder is never touched",
    examples: [
      { command: "tack source remove brain" },
      { command: "tack source remove 00000000-0000-4000-8000-000000000001 --apply" },
    ],
  },
});
