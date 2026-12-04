import { Effect, Option, Schema } from "effect";
import { Argument, Flag } from "effect/cli";
import {
  booleanFlag,
  cwdFlag,
  optionalIntegerFlag,
  optionalStringFlag,
  previewApply,
  projectFlag,
  selectorOf,
  userFlag,
} from "../command/grammar.ts";
import type { HelpRow } from "../command/help.ts";
import { defineCommand, defineGroup } from "../command/spec.ts";
import { ScriptShowPayloadSchema } from "./declaration.ts";
import {
  HistoryClearApplicationSchema,
  HistoryClearPlanSchema,
  historyListBounds,
  HistoryListPayloadSchema,
  HistoryRecordSchema,
  isHistoryRunId,
} from "./history.ts";
import { ScriptRunPayloadSchema } from "./run.ts";
import { TypesPlanSchema } from "./types-file.ts";

/** The `script` group: its parent only holds the script commands, and shares no flag. */
export const scriptGroup = defineGroup({
  name: "script",
  owner: "scripts",
  shared: {},
  description:
    "Run trusted scripts and inspect their retained history; `catalog --kind script` lists scripts",
});

const scriptReference = Argument.String("reference").pipe(
  Argument.withDescription("Declared script name, optionally qualified by source"),
);

/** `tack script run`: run one declared script against exactly one target. */
export const scriptRun = defineCommand({
  tag: "script-run",
  owner: "scripts",
  group: scriptGroup,
  grammar: {
    reference: scriptReference,
    cwd: cwdFlag,
    root: optionalStringFlag("root", "Run in this registered project root"),
    projectName: projectFlag,
    user: userFlag,
    inputJson: optionalStringFlag("input-json", "Read the run input from this JSON text"),
    inputFile: optionalStringFlag("input-file", "Read the run input from this JSON file"),
    inputStdin: booleanFlag("input-stdin", "Read the run input from standard input"),
    quiet: booleanFlag("quiet", "Capture logs without mirroring them to standard error"),
    timeoutMs: optionalStringFlag(
      "timeout",
      "Interrupt the run after this many milliseconds; a positive integer",
    ),
    words: Argument.String("arguments").pipe(
      Argument.withDescription("The script's own arguments, after --, such as -- --name Ada"),
      Argument.variadic(),
    ),
  },
  decode: ({
    reference,
    cwd,
    root,
    projectName,
    user,
    inputJson,
    inputFile,
    inputStdin,
    quiet,
    timeoutMs,
    words,
  }) => {
    const targetCount =
      Number(user) + Number(projectName !== undefined) + Number(root !== undefined);
    return Effect.succeed({
      reference,
      request: {
        selector: selectorOf({ projectName, user }),
        ...(targetCount > 1 ? { targetConflict: true } : {}),
        ...(cwd === undefined ? {} : { cwd }),
        ...(root === undefined ? {} : { root }),
        ...(inputJson === undefined ? {} : { inputJson }),
        ...(inputFile === undefined ? {} : { inputFile }),
        ...(timeoutMs === undefined ? {} : { timeoutMs: Number(timeoutMs) }),
        ...(words.length === 0 ? {} : { words }),
        inputStdin,
        quiet,
      },
    });
  },
  operands: { reference: "owned", arguments: "free" },
  afterTerminator: {
    operand: "words",
    advice:
      "Put the script's own arguments after --, such as: tack script run report -- --name Ada.",
  },
  writes: "script",
  userTarget: "always",
  payloads: { result: ScriptRunPayloadSchema },
  help: {
    row: { group: "scripts", usage: "script run <reference>", summary: "run a declared script" },
    description:
      "Run one declared script against exactly one target: --user, --project, --root, or the deepest registered root containing --cwd",
    examples: [
      { command: "tack script run report --project demo" },
      { command: "tack script run report --project demo -- --repo nclsndr/tack --limit 5" },
      { command: "tack script run brain:nested-report --root /path/to/worktree --quiet" },
      { command: "tack script run report --user --input-stdin --timeout 30000" },
    ],
  },
});

/** `tack script show`: one declared script's description, file, arguments and secrets. */
export const scriptShow = defineCommand({
  tag: "script-show",
  owner: "scripts",
  group: scriptGroup,
  grammar: { reference: scriptReference },
  operands: { reference: "owned" },
  writes: "nothing",
  payloads: { result: ScriptShowPayloadSchema },
  help: {
    row: {
      group: "scripts",
      usage: "script show <reference>",
      summary: "a script's arguments and secrets",
    },
    description:
      "Show one declared script: its description, file, arguments and secrets. Tack loads the script to read them but never runs it",
    examples: [{ command: "tack script show report" }],
  },
});

/** `tack script types`: editor types for a source's scripts, generated from the running Tack. */
export const scriptTypes = defineCommand({
  tag: "script-types",
  owner: "scripts",
  group: scriptGroup,
  grammar: {
    target: Argument.String("target").pipe(
      Argument.withDescription(
        "The source: the path of the folder that holds its tack.yaml, its registration ID or its label; defaults to the current folder",
      ),
      Argument.optional,
    ),
    ...previewApply,
  },
  decode: ({ target, apply }) =>
    Effect.succeed({ ...(Option.isSome(target) ? { target: target.value } : {}), apply }),
  operands: { target: "source-targets" },
  writes: "files",
  payloads: { plan: TypesPlanSchema, applied: TypesPlanSchema },
  help: {
    row: {
      group: "scripts",
      usage: "script types [target]",
      summary: "editor types for a source's scripts",
    },
    description:
      "Preview writing tack-env.d.ts, the types of the script API this Tack provides, and a tsconfig.json when the source has none; --apply writes them. Commit both, and rerun after upgrading Tack",
    examples: [
      { command: "tack script types tools" },
      { command: "tack script types --apply", description: "Write them in the current folder" },
    ],
  },
});

const historyIntegerFlag = (
  name: string,
  bounds: { readonly minimum: number; readonly maximum: number },
  fallback: number,
  description: string,
) => optionalIntegerFlag(name, bounds, description).pipe(Flag.map((value) => value ?? fallback));

/** The row `script history` and `script history show` share. */
const historyRow: HelpRow = {
  group: "scripts",
  usage: "script history [show <run-id>]",
  summary: "past runs",
};

/** `tack script history`: retained runs, newest first. */
export const scriptHistoryList = defineCommand({
  tag: "script-history-list",
  owner: "scripts",
  group: scriptGroup,
  grammar: {
    limit: historyIntegerFlag(
      "limit",
      { minimum: 1, maximum: historyListBounds.maximumLimit },
      historyListBounds.defaultLimit,
      `Return at most this many newest runs; defaults to ${historyListBounds.defaultLimit}, at most ${historyListBounds.maximumLimit}`,
    ),
    offset: historyIntegerFlag(
      "offset",
      { minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      0,
      "Skip this many newest runs; defaults to 0",
    ),
  },
  writes: "nothing",
  payloads: { result: HistoryListPayloadSchema },
  help: {
    row: historyRow,
    description: "Inspect and clear retained script run history",
    examples: [{ command: "tack script history --limit 50 --offset 20" }],
  },
});

/** `tack script history show`: one retained run record. */
export const scriptHistoryShow = defineCommand({
  tag: "script-history-show",
  owner: "scripts",
  group: scriptGroup,
  grammar: {
    runId: Argument.String("run-id").pipe(
      Argument.withSchema(Schema.String.check(Schema.makeFilter(isHistoryRunId))),
      Argument.withDescription("Run ID from script run or script history"),
    ),
  },
  operands: { "run-id": "free" },
  writes: "nothing",
  payloads: { result: HistoryRecordSchema },
  help: {
    row: historyRow,
    description: "Show one retained run record, including pending records",
    examples: [{ command: "tack script history show 00000000-0000-4000-8000-000000000001" }],
  },
});

/** `tack script history clear`: delete the retained run records. */
export const scriptHistoryClear = defineCommand({
  tag: "script-history-clear",
  owner: "scripts",
  group: scriptGroup,
  grammar: { ...previewApply },
  writes: "files",
  payloads: { plan: HistoryClearPlanSchema, applied: HistoryClearApplicationSchema },
  help: {
    row: { group: "scripts", usage: "script history clear", summary: "delete past runs" },
    description: "Preview how many retained run records would be deleted; --apply deletes them",
    examples: [
      { command: "tack script history clear" },
      { command: "tack script history clear --apply" },
    ],
  },
});
