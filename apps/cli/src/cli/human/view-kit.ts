import type { ViewKit } from "@tackup/definitions";
import { shellWord, selectorFlags } from "@tackup/definitions";
import { commandLine } from "../envelope/command-line.ts";
import { oneLine } from "../envelope/one-line.ts";
import { frameView, isRecord } from "./frame.ts";
import { entryLines, facts, indented, resultViewOf } from "./inspection-support.ts";
import { mutationViewOf } from "./mutation-views.ts";
import { statementLines } from "./removal-rows.ts";
import { removalViewOf } from "./removal-views.ts";
import {
  formatBytes,
  instant,
  isRunId,
  period,
  timeOfDay,
  valueLines,
  withoutPayload,
} from "./run-text.ts";
import { cell, flow, paragraph, pathsIn, table, truncate, wrapText } from "./text.ts";
import { addressText, factRows, headingLines, issueLines, plural } from "./view.ts";

/** The core's view helpers, as the text views of an extension receive them. */
export const viewKit: ViewKit = {
  cell,
  flow,
  paragraph,
  truncate,
  pathsIn,
  issueLines,
  wrapText,
  table,
  factRows,
  headingLines,
  plural,
  addressText,
  entryLines,
  facts,
  indented,
  valueLines,
  statementLines,
  frameView,
  withoutPayload,
  resultView: resultViewOf,
  mutationView: mutationViewOf,
  removalView: removalViewOf,
  isRecord,
  oneLine,
  formatBytes,
  instant,
  period,
  timeOfDay,
  isRunId,
  commandLine,
  selectorFlags,
  shellWord,
};
