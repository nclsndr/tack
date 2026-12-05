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
  Argument.withDescription("Directory that contains the source's tack.yaml declaration"),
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
      "Register, check, relocate and remove sources; bare `source` inspects every registered source, its health and what each of its declarations contributes. A source is named by its label, its registration ID or its folder path",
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
      "Declare the source in a new tack.yaml from this JSON declaration, or - to read it from standard input; tack guide tack-yaml lists every key",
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
      "Preview registering a source: for a folder that has a tack.yaml, what it holds and the name it takes; --apply registers it. For a folder without one, give its declaration as JSON with --config '<json>', or --config - to read it from standard input: source add validates it as tack source check would, previews the tack.yaml it would write and what each entry finds, and --apply writes it and registers the source. --config never writes over an existing tack.yaml.",
    examples: [
      {
        command: "tack source add /path/to/source",
        description: "Preview registering a source that has a tack.yaml",
      },
      { command: "tack source add /path/to/source --apply", description: "Register it" },
      {
        command: `tack source add ~/brain --config '{"version":1,"name":"brain","skills":[{"path":"skills"}]}'`,
        description: "Preview the tack.yaml a JSON declaration writes for a folder without one",
      },
      {
        command: `tack source add ~/brain --config '{"version":1,"name":"brain","skills":[{"path":"skills"}]}' --apply`,
        description: "Write the previewed tack.yaml and register the source",
      },
      {
        command: "tack source add ~/skills --config -",
        description:
          'Preview the declaration piped to standard input, such as {"version":1,"name":"skills","skills":[{"path":"."}]} for a folder of skills',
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
        "The registered source: its label, its registration ID or its old folder path; a source that is gone has no label",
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
    description:
      "Point a registered source at a new directory, keeping its registration ID. Name the source by its label, its registration ID or the folder it was registered at",
    examples: [
      { command: "tack source relocate ~/old/agent-setup ~/code/agent-setup" },
      {
        command: "tack source relocate 00000000-0000-4000-8000-000000000001 /path/to/moved-source",
      },
    ],
  },
});

/** `tack source remove`: preview removing a registered source and everything it delivered. */
export const sourceRemove = defineCommand({
  tag: "source-remove",
  owner: "core",
  grammar: {
    source: Argument.String("source").pipe(
      Argument.withDescription(
        "The source: its label, its registration ID or its folder path; a source that is gone has no label",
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
      "Preview removing a registered source: every link of its resources, its picks and attachments in every namespace and the fixed profile applications of the profiles it declares; --apply removes them, then the registration. The source directory is never touched.",
    examples: [
      { command: "tack source remove brain" },
      { command: "tack source remove 00000000-0000-4000-8000-000000000001 --apply" },
    ],
  },
});
