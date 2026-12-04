import { defineCommand, InvocationIssue, previewApply } from "@tackup/definitions";
import { Effect, Option } from "effect";
import { Argument, Flag } from "effect/cli";
import {
  ImportApplicationSchema,
  ImportListSchema,
  ImportPlanSchema,
  ImportRemovalApplicationSchema,
  ImportRemovalPlanSchema,
} from "../../domain/imports/import-schema.ts";
import { exampleLocation, locationHelpText } from "../../domain/imports/providers/registry.ts";
import { booleanFlag, optionalStringFlag } from "./flag-utils.ts";
import { inspectListRow } from "./help-rows.ts";

const example = exampleLocation();

/** `tack import`: the imported skills of every registered source, offline. */
export const importList = defineCommand({
  tag: "import-list",
  owner: "core",
  grammar: {},
  writes: "nothing",
  listSpellings: false,
  payloads: { result: ImportListSchema },
  help: {
    row: inspectListRow,
    description:
      "Copy skills from a remote location into a source you own; bare `import` lists the imported skills of every registered source, offline",
    examples: [{ command: "tack import" }],
  },
});

/** `tack import add`: copy chosen skills from a remote location into a source you own. */
export const importAdd = defineCommand({
  tag: "import-add",
  owner: "core",
  grammar: {
    location: Argument.String("location").pipe(Argument.withDescription(locationHelpText())),
    into: optionalStringFlag(
      "into",
      "The registered source that receives the skills, SOURCE or SOURCE:FOLDER, the source by its label, registration ID or folder; required with --apply",
    ),
    // `Flag.optional` keeps the repeatable flag documented as optional.
    skills: Flag.optional(Flag.String("skill").pipe(Flag.atLeast(0))).pipe(
      // Coverage skip: Flag.atLeast(0) always yields a list, so the empty fallback never runs.
      /* v8 ignore next -- @preserve */
      Flag.map((values) => Option.getOrElse(values, () => [])),
      Flag.withDescription("Import this skill by name; repeat for several"),
    ),
    all: booleanFlag("all", "Import every importable skill in the location"),
    fullDepth: booleanFlag("full-depth", "Search every folder up to five levels deep"),
    ...previewApply,
  },
  decode: ({ location, into, skills, all, fullDepth, apply }) =>
    all && skills.length > 0
      ? Effect.fail(
          new InvocationIssue({
            code: "invalid-flag",
            message: "--all cannot be used with --skill.",
          }),
        )
      : Effect.succeed({
          location,
          ...(into === undefined ? {} : { into }),
          skills,
          all,
          fullDepth,
          apply,
        }),
  operands: { location: "free" },
  writes: "files",
  payloads: { plan: ImportPlanSchema, applied: ImportApplicationSchema },
  help: {
    row: {
      group: "maintain",
      usage: "import add <location>",
      summary: "copy skills from a remote location into a source",
    },
    description:
      "Preview a remote location and copy chosen skills into a declared skills folder of a source you own; --apply requires --into, writes the folder and an imports record in the source's tack.yaml, and delivers nothing until sync",
    examples: [
      { command: `tack import add ${example}`, description: "List what the location offers" },
      {
        command: `tack import add ${example} --skill pdf --into my-skills`,
        description: "Preview the copy and where it will be delivered",
      },
      { command: `tack import add ${example} --skill pdf --into my-skills --apply` },
      {
        command: `tack import add ${example} --all --into my-skills:vendor/skills --apply`,
        description: "Use a named declared skills folder",
      },
    ],
  },
});

/** `tack import remove`: delete an imported skill's folder and its imports record. */
export const importRemove = defineCommand({
  tag: "import-remove",
  owner: "core",
  grammar: {
    reference: Argument.String("reference").pipe(
      Argument.withDescription("An imported skill: name or source:name"),
    ),
    force: booleanFlag("force", "Delete the folder even when it has local changes"),
    ...previewApply,
  },
  operands: { reference: "free" },
  writes: "files",
  payloads: { plan: ImportRemovalPlanSchema, applied: ImportRemovalApplicationSchema },
  help: {
    row: {
      group: "maintain",
      usage: "import remove <reference>",
      summary: "delete an imported skill",
    },
    description:
      "Preview deleting an imported skill's folder and its imports record; --apply deletes them, and a locally changed folder needs --force. Offline",
    examples: [
      { command: "tack import remove my-skills:pdf" },
      { command: "tack import remove my-skills:pdf --apply" },
    ],
  },
});
