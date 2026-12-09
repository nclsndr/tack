import { Option, Schema } from "effect";
import {
  executionLimits,
  type ExtensionView,
  type FactRow,
  type OperatorRunResult,
  type RunFailure,
  RunFailureSchema,
  type ErrorLocation,
  locationText,
  type NestedError,
  ScriptErrorReportSchema,
  type scriptRun,
  type ViewKit,
  type ViewStyle,
} from "@tackup/definitions";

/** The `script run` view and the run facts the history views share, over the core's view kit. */
export const scriptRunViews = (kit: ViewKit) => {
  const {
    cell,
    commandLine,
    factRows,
    formatBytes,
    frameView,
    isRecord,
    isRunId,
    oneLine,
    paragraph,
    plural,
    timeOfDay,
    truncate,
    valueLines,
    withoutPayload,
  } = kit;

  const decodeFailure = Schema.decodeUnknownOption(RunFailureSchema);

  const markOf = (classification: RunFailure["classification"]) =>
    classification === "success" ? "✓" : classification === "interruption" ? "!" : "✗";

  const paintOf = (classification: RunFailure["classification"], style: ViewStyle) =>
    classification === "success"
      ? style.green
      : classification === "interruption"
        ? style.yellow
        : style.red;

  /** `✗ timeout at execution stage (domain)`: the code and stage, never color alone. */
  const outcomeText = (outcome: RunFailure) =>
    `${markOf(outcome.classification)} ${outcome.code} at ${outcome.stage} stage${
      outcome.classification === "success" ? "" : ` (${outcome.classification})`
    }`;

  const outcomeFact = (outcome: RunFailure, style: ViewStyle): FactRow => [
    "Outcome",
    [cell(outcomeText(outcome), paintOf(outcome.classification, style))],
  ];

  /** Finalization and, when the supervisor ended the run, how it was terminated. */
  const finalizationFacts = (
    result: OperatorRunResult,
    style: ViewStyle,
  ): ReadonlyArray<FactRow> => [
    [
      "Finalization",
      [
        cell(
          result.finalization === "not-started" ? "not started" : result.finalization,
          result.finalization === "incomplete" ? style.yellow : undefined,
        ),
      ],
    ],
    ...(result.termination === undefined
      ? []
      : ([
          [
            "Termination",
            [cell(`${result.termination.reason}${result.termination.forced ? " (forced)" : ""}`)],
          ],
        ] satisfies ReadonlyArray<FactRow>)),
  ];

  const sourceOrder = ["stdout", "stderr", "script", "shell", "supervisor"] as const;

  /** The log display limits: what was kept and observed, whether it was cut, and the limits. */
  const logSummary = (result: OperatorRunResult, style: ViewStyle): ReadonlyArray<string> => {
    const { logs, logTruncation } = result;
    const perSource = sourceOrder
      .map((source) => [source, logs.filter((log) => log.source === source).length] as const)
      .filter(([, count]) => count > 0)
      .map(([source, count]) => `${source} ${count}`);
    const limits = `${plural(executionLimits.logEvents, "event")} and ${formatBytes(executionLimits.logBytes)}`;
    const kept = `${logs.length} of ${plural(logTruncation.observedEvents, "event")} kept, ${formatBytes(logTruncation.observedBytes)} observed${
      perSource.length === 0 ? "" : ` (${perSource.join(", ")})`
    }`;
    const status = logTruncation.truncated
      ? `Truncated${logTruncation.reasons.length === 0 ? "" : ` (${logTruncation.reasons.join(", ")})`}; the limits are ${limits}.`
      : `Not truncated; the limits are ${limits}.`;
    return [
      ...paragraph(kept, { width: style.width, indent: 2 }),
      ...paragraph(status, {
        width: style.width,
        indent: 2,
        ...(logTruncation.truncated ? { paint: style.yellow } : {}),
      }),
    ];
  };

  /** The primary value, compact when it fits and otherwise cut to a few lines. */
  const valueBlock = (
    title: string,
    value: unknown,
    style: ViewStyle,
  ): { readonly lines: ReadonlyArray<string>; readonly truncated: boolean } => {
    const shown = valueLines(value, style, { indent: "  ", maxLines: 12 });
    return { lines: [style.bold(title), ...shown.lines], truncated: shown.truncated };
  };

  const decodePrimary = Schema.decodeUnknownOption(
    Schema.Struct({
      primary: Schema.Struct({
        status: Schema.Literals(["success", "failure"]),
        encoded: Schema.optionalKey(Schema.Json),
      }),
    }),
  );

  /**
   * The script's own result inside the worker's core outcome: the value it returned, or the encoded
   * failure it raised. The status, stage and code around it are already the Outcome row.
   */
  const primaryValueBlock = (core: unknown, style: ViewStyle) => {
    const primary = Option.getOrUndefined(decodePrimary(core))?.primary;
    if (primary === undefined || Object.hasOwn(primary, "encoded") === false) return undefined;
    return valueBlock(
      primary.status === "success" ? "Value" : "Failure value",
      primary.encoded,
      style,
    );
  };

  const decodeErrorReport = Schema.decodeUnknownOption(
    Schema.Struct({ error: ScriptErrorReportSchema }),
  );

  /** The names a report gives a thrown value that is no `Error`: its `typeof`. */
  const valueTypes: ReadonlySet<string> = new Set([
    "string",
    "number",
    "bigint",
    "boolean",
    "symbol",
    "undefined",
    "object",
    "function",
  ]);

  /** `TypeError: message`, or the message alone for a thrown value that is no `Error`. */
  const errorTitle = (error: NestedError) =>
    valueTypes.has(error.name) === true ? error.message : `${error.name}: ${error.message}`;

  /** `at ownerTeams (scripts/lib/manifest.ts:10:20)`, as a runtime prints a frame. */
  const frameText = (location: ErrorLocation) =>
    location.function === undefined
      ? `at ${locationText(location)}`
      : `at ${location.function} (${locationText(location)})`;

  /** How many of the script's frames the run view lists; `--json` keeps the rest. */
  const shownFrameCount = 5;

  /**
   * The source line at a location under a line-number gutter, without its indentation, and a caret
   * under its column when the column falls inside the line.
   */
  const codeLines = (
    location: ErrorLocation,
    source: string,
    indent: number,
    style: ViewStyle,
  ): ReadonlyArray<string> => {
    const trimmed = source.trimStart();
    const gutter = `${" ".repeat(indent)}${location.line} | `;
    const blank = `${" ".repeat(gutter.length - 2)}| `;
    const column =
      location.column === undefined ? -1 : location.column - 1 - (source.length - trimmed.length);
    const room = Math.max(10, style.width - gutter.length);
    // A column of the line past the room scrolls it, so the caret stays under its code.
    const skipped =
      column < room - 1 || column >= trimmed.length ? 0 : column - Math.floor(room / 2);
    const code = skipped === 0 ? trimmed : `…${trimmed.slice(skipped + 1)}`;
    const caret = column - skipped;
    return [
      `${style.dim(gutter)}${truncate(code, room)}`,
      ...(column >= 0 && caret < Math.min(code.length, room)
        ? [`${style.dim(blank)}${" ".repeat(caret)}${style.red("^")}`]
        : []),
    ];
  };

  /**
   * Where a script's defect was thrown: its title, the script's own frames with the code line under
   * the first, then one line per cause and per aggregated error. `undefined` without a report.
   */
  const errorBlock = (outcome: RunFailure, style: ViewStyle) => {
    const error = Option.getOrUndefined(decodeErrorReport(outcome.details))?.error;
    if (error === undefined) return undefined;
    const frames = error.frames ?? (error.location === undefined ? [] : [error.location]);
    const hidden = frames.length - shownFrameCount + (error.omittedFrames ?? 0);
    const nestedLine = (label: string, nested: NestedError) =>
      paragraph(
        `${label} ${errorTitle(nested)}${nested.location === undefined ? "" : ` (${locationText(nested.location)})`}`,
        { width: style.width, indent: 4, hang: 6 },
      );
    return [
      style.bold("Error"),
      ...paragraph(errorTitle(error), { width: style.width, indent: 2, hang: 4 }),
      ...frames
        .slice(0, shownFrameCount)
        .flatMap((frame, index) => [
          ...paragraph(frameText(frame), { width: style.width, indent: 4, hang: 6 }),
          ...(index === 0 && error.source !== undefined
            ? codeLines(frame, error.source, 6, style)
            : []),
        ]),
      ...(hidden > 0
        ? paragraph(`${plural(hidden, "more frame")}; --json lists them.`, {
            width: style.width,
            indent: 4,
            paint: style.dim,
          })
        : []),
      ...(error.causes ?? []).flatMap((cause) => nestedLine("Caused by:", cause)),
      ...(error.errors ?? []).flatMap((item) => nestedLine("Includes:", item)),
    ];
  };

  /** What the envelope says about the run's retained record. */
  const historyStatus = (result: OperatorRunResult, style: ViewStyle): FactRow => {
    const { outcome } = result;
    if (outcome.stage === "history")
      return ["History", [cell("not saved; the history write failed", style.red)]];
    if (outcome.code === "state_not_initialized")
      return ["History", [cell("no record; Tack state is not initialized")]];
    return ["History", [cell("full record saved")]];
  };

  /** The outcome of a run whose history write failed is nested under the history failure. */
  const runOutcomeBeforeHistory = (result: OperatorRunResult): RunFailure | undefined => {
    if (result.outcome.stage !== "history") return undefined;
    const nested = result.outcome.details;
    return isRecord(nested)
      ? Option.getOrUndefined(decodeFailure(nested["runOutcome"]))
      : undefined;
  };

  /** One script run: outcome and stage, finalization, history status, value and log limits. */
  const scriptRunView: ExtensionView<typeof scriptRun> = (envelope, payloads, style) => {
    if (envelope.result === null) return withoutPayload(envelope, style);
    if (Option.isNone(payloads.result) === true) return undefined;
    const result = payloads.result.value;

    const { outcome } = result;
    const reported = envelope.diagnostics.some(
      (diagnostic) => diagnostic.code === outcome.code && diagnostic.message === outcome.message,
    );
    const before = runOutcomeBeforeHistory(result);
    const saved = outcome.stage !== "history" && outcome.code !== "state_not_initialized";
    const value = primaryValueBlock(result.core, style);
    const error = errorBlock(outcome, style);

    return frameView(envelope, style, {
      body: [
        factRows(
          [
            ["Run", [cell(result.runId)]],
            outcomeFact(outcome, style),
            ...(reported
              ? []
              : ([["Message", [cell(outcome.message)]]] satisfies ReadonlyArray<FactRow>)),
            ...(before === undefined
              ? []
              : ([
                  [
                    "Run outcome",
                    [
                      cell(
                        `${outcomeText(before)}: ${before.message}`,
                        paintOf(before.classification, style),
                      ),
                    ],
                  ],
                ] satisfies ReadonlyArray<FactRow>)),
            ...finalizationFacts(result, style),
            historyStatus(result, style),
          ],
          style,
        ),
        error,
        value === undefined
          ? undefined
          : [
              ...value.lines,
              ...(value.truncated
                ? paragraph("Value cut to fit; --json prints the whole report.", {
                    width: style.width,
                    indent: 2,
                    paint: style.dim,
                  })
                : []),
            ],
        [style.bold("Logs"), ...logSummary(result, style)],
      ],
      hints:
        saved && isRunId(result.runId) ? [commandLine("script-history-show", result.runId)] : [],
    });
  };

  /** How many log events one history record view lists before pointing at `--json`. */
  const shownLogCount = 20;

  /** The log events kept in a record, one truncated line each. */
  const logLines = (result: OperatorRunResult, style: ViewStyle): ReadonlyArray<string> =>
    result.logs.slice(0, shownLogCount).map((log) => {
      const prefix = `  #${log.sequence} ${log.source} ${timeOfDay(log.timestamp)}  `;
      return `${prefix}${truncate(oneLine(log.content), Math.max(10, style.width - prefix.length))}`;
    });
  return {
    markOf,
    paintOf,
    outcomeFact,
    finalizationFacts,
    logSummary,
    valueBlock,
    primaryValueBlock,
    errorBlock,
    scriptRunView,
    shownLogCount,
    logLines,
  };
};
