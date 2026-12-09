import { Effect, type FileSystem, type Path, Schema, type Scope } from "effect";
import type { SecureRandom } from "effect/crypto";
import {
  clearScriptHistory,
  describeScript,
  listScriptHistory,
  runOperatorScript,
  showScriptHistory,
} from "./execution.ts";
import {
  type ExtensionHost,
  type HistoryList,
  implementFor,
  type OperatorRunResult,
  type OutcomeBuilders,
  RunResultSchema,
  scriptHistoryClear,
  scriptHistoryList,
  scriptHistoryShow,
  scriptRun,
  ScriptsHost,
  scriptShow,
  selectorFlags,
  shellWord,
  type ViewKit,
} from "@tackup/definitions";
import {
  ExecutionError,
  type ExecutionWorker,
  type RunHistory,
} from "./services/execution-platform.ts";
import { historyViews } from "./views/history-views.ts";
import { scriptRunViews } from "./views/run-views.ts";
import { scriptShowViews } from "./views/show-view.ts";
import { withScriptFailures } from "./failure.ts";

/** The services a script or `types` command uses, which the core provides. */
export type ScriptServices =
  | ScriptsHost
  | FileSystem.FileSystem
  | ExecutionWorker
  | RunHistory
  | Path.Path
  | Scope.Scope
  | SecureRandom.SecureRandom;

/** Pairs a script spec with its implementation, for the core as the scripts extension's host. */
const implement = implementFor<ExtensionHost<ScriptServices>>();

/** The target flags a run was asked for, quoted, so that a suggested command keeps them. */
const scriptTargetFlags = (request: {
  readonly selector: { readonly _tag: string; readonly projectName?: string };
  readonly cwd?: string;
}): ReadonlyArray<string> =>
  [
    ...selectorFlags(request.selector),
    ...(request.cwd === undefined ? [] : ["--cwd", request.cwd]),
  ].map(shellWord);

/**
 * The outcome's details for the run's diagnostic, `{ outcome }` beside its stage, without the
 * error report: the result carries it once, and the run view shows it as its Error block.
 */
const diagnosticDetails = (details: OperatorRunResult["outcome"]["details"]) => {
  if (typeof details !== "object" || details === null || Array.isArray(details))
    return details === undefined ? {} : { outcome: details };
  const kept = Object.entries(details).filter(([key]) => key !== "error");
  return kept.length === 0 ? {} : { outcome: Object.fromEntries(kept) };
};

/** `tack script run`: the run's result; a run that did not succeed reports its failure beside it. */
export const scriptRunOutcome = <Built>(
  outcome: OutcomeBuilders<typeof scriptRun.payloads, Built>,
  result: OperatorRunResult,
) =>
  outcome.result(
    result,
    result.outcome.classification === "success"
      ? undefined
      : {
          failure: {
            classification: result.outcome.classification,
            code: result.outcome.code,
            message: result.outcome.message,
            details: {
              stage: result.outcome.stage,
              ...diagnosticDetails(result.outcome.details),
            },
          },
        },
  );

/** `tack script history`: one page, partial when some retained records could not be read. */
export const historyListOutcome = <Built>(
  outcome: OutcomeBuilders<typeof scriptHistoryList.payloads, Built>,
  list: HistoryList,
) =>
  outcome.result(list, {
    warnings:
      list.issues.length > 0
        ? [
            {
              code: "history-partial",
              details: { skipped: list.issues.length },
              message: "Some retained run records could not be read; see the result issues.",
            },
          ]
        : [],
  });

/** The script commands, with their text views over the core's view kit, in the order of their specs. */
export const scriptCommands = (kit: ViewKit) => {
  const { historyClearView, historyListView, historyShowView } = historyViews(kit);
  const { scriptRunView } = scriptRunViews(kit);
  const { scriptShowView } = scriptShowViews(kit);

  /** `tack script show`: one declared script, loaded but never run. */
  const showCommand = implement(scriptShow, {
    run: (invocation, { stateOptions, outcome }) =>
      withScriptFailures(
        Effect.gen(function* () {
          const entry = yield* (yield* ScriptsHost).resolveScript(
            stateOptions,
            invocation.reference,
            "tack script show",
          );
          return yield* describeScript(stateOptions, entry.address);
        }).pipe(Effect.map((described) => outcome.result(described))),
      ),
    view: scriptShowView,
  });

  /** `tack script run`: one supervised run. */
  const runCommand = implement(scriptRun, {
    // Its supervisor owns signals until history settles.
    ownsInterruption: true,
    run: (invocation, { stateOptions, outcome }) =>
      withScriptFailures(
        Effect.gen(function* () {
          const host = yield* ScriptsHost;
          const selector = invocation.request.selector;
          if (
            selector._tag === "project" &&
            (yield* host.projectRegistered(stateOptions, selector.projectName)) === false
          )
            return yield* new ExecutionError({
              stage: "resolution",
              code: "run_project_not_registered",
              message: `Project "${selector.projectName}" is not registered. Run \`tack project\` to list registered projects and roots.`,
              classification: "invalid-configuration",
              details: { projectName: selector.projectName },
            });
          const entry = yield* host.resolveScript(
            stateOptions,
            invocation.reference,
            "tack script run",
            scriptTargetFlags(invocation.request),
          );
          return yield* runOperatorScript(stateOptions, {
            ...invocation.request,
            address: entry.address,
          });
        }).pipe(
          Effect.flatMap((result) =>
            Schema.decodeUnknownEffect(RunResultSchema)(result).pipe(
              Effect.mapError(
                () =>
                  new ExecutionError({
                    stage: "worker",
                    code: "run_result_invalid",
                    message: "The execution host returned an invalid run result.",
                    classification: "internal",
                  }),
              ),
            ),
          ),
          Effect.map((result) => scriptRunOutcome(outcome, result)),
        ),
      ),
    view: scriptRunView,
  });

  /** `tack script history`: retained runs, newest first. */
  const historyListCommand = implement(scriptHistoryList, {
    run: (invocation, { stateOptions, outcome }) =>
      withScriptFailures(
        listScriptHistory(stateOptions, {
          limit: invocation.limit,
          offset: invocation.offset,
        }).pipe(Effect.map((list) => historyListOutcome(outcome, list))),
      ),
    view: historyListView,
  });

  /** `tack script history show`: one retained run record. */
  const historyShowCommand = implement(scriptHistoryShow, {
    run: (invocation, { stateOptions, outcome }) =>
      withScriptFailures(
        showScriptHistory(stateOptions, invocation.runId).pipe(
          Effect.map((record) => outcome.result(record)),
        ),
      ),
    view: historyShowView,
  });

  /** `tack script history clear`: delete the retained run records with `--apply`. */
  const historyClearCommand = implement(scriptHistoryClear, {
    run: (invocation, { stateOptions, outcome }) =>
      withScriptFailures(
        clearScriptHistory(stateOptions, invocation.apply).pipe(
          Effect.map((execution) => outcome.report(execution)),
        ),
      ),
    view: historyClearView,
  });

  return [
    runCommand,
    showCommand,
    historyListCommand,
    historyShowCommand,
    historyClearCommand,
  ] as const;
};
