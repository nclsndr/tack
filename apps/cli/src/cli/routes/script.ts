import { Effect, Schema } from "effect";
import {
  clearScriptHistory,
  describeScript,
  listScriptHistory,
  runOperatorScript,
  showScriptHistory,
} from "../../features/execution/execution.ts";
import {
  RunResultSchema,
  scriptHistoryClear,
  scriptHistoryList,
  scriptHistoryShow,
  scriptRun,
  scriptShow,
} from "@tackup/definitions";
import { ExecutionError } from "../../services/execution-platform.ts";
import {
  readInvocationSnapshot,
  resolveInvocationCatalog,
} from "../../features/snapshot/command-snapshot.ts";
import {
  ResourceReferenceError,
  resolveResourceReference,
} from "../../features/sources/resource-reference.ts";
import { commandLine, selectorFlags } from "../envelope/command-line.ts";
import { shellWord } from "../../domain/hints/next-commands.ts";
import { notRegistered } from "../envelope/errors.ts";
import {
  historyListOutcome,
  previewOutcome,
  resultAs,
  resultOutcome,
  scriptRunOutcome,
} from "../envelope/outcomes.ts";
import { historyViews } from "../human/run-history.ts";
import { scriptRunViews } from "../human/run-script.ts";
import { scriptShowViews } from "../human/script-show.ts";
import { viewKit } from "../human/view-kit.ts";
import { withScriptFailures } from "./script-failure.ts";
import { implement } from "./route.ts";

const { historyClearView, historyListView, historyShowView } = historyViews(viewKit);
const { scriptRunView } = scriptRunViews(viewKit);
const { scriptShowView } = scriptShowViews(viewKit);
/** The target flags a run was asked for, quoted, so that a suggested command keeps them. */
const scriptTargetFlags = (request: {
  readonly selector: { readonly _tag: string; readonly projectName?: string };
  readonly root?: string;
  readonly cwd?: string;
}): ReadonlyArray<string> =>
  [
    ...selectorFlags(request.selector),
    ...(request.root === undefined ? [] : ["--root", request.root]),
    ...(request.cwd === undefined ? [] : ["--cwd", request.cwd]),
  ].map(shellWord);

/** `tack script show`: one declared script, loaded but never run. */
const showCommand = implement(scriptShow, {
  run: (invocation, { stateOptions }) =>
    withScriptFailures(
      Effect.gen(function* () {
        const catalog = yield* resolveInvocationCatalog(stateOptions);
        const entry = yield* resolveResourceReference(
          catalog,
          invocation.reference,
          ["script"],
          commandLine("script-show"),
        );
        // Coverage skip: the reference resolves only scripts; this narrows the type for the compiler.
        /* v8 ignore next -- @preserve */
        if (entry.address.kind !== "script")
          return yield* new ResourceReferenceError({
            code: "resource-not-found",
            message: `No script matches ${invocation.reference}.`,
            candidates: [],
          });
        return yield* describeScript(stateOptions, entry.address);
      }).pipe(Effect.map(resultAs("script-show"))),
    ),
  view: scriptShowView,
});

/** `tack script run`: one supervised run. */
const runCommand = implement(scriptRun, {
  // A run may target the user, and its supervisor owns signals until history settles.
  needsHome: () => true,
  ownsInterruption: true,
  run: (invocation, { stateOptions }) =>
    withScriptFailures(
      Effect.gen(function* () {
        const selector = invocation.request.selector;
        if (selector._tag === "project") {
          const { state } = yield* readInvocationSnapshot(stateOptions);
          if (!state.data.projects.some((project) => project.name === selector.projectName))
            return yield* new ExecutionError({
              stage: "resolution",
              code: "run_project_not_registered",
              message: notRegistered(selector.projectName),
              classification: "invalid-configuration",
              details: { projectName: selector.projectName },
            });
        }
        const catalog = yield* resolveInvocationCatalog(stateOptions);
        const entry = yield* resolveResourceReference(
          catalog,
          invocation.reference,
          ["script"],
          commandLine("script-run"),
          undefined,
          scriptTargetFlags(invocation.request),
        );
        // Coverage skip: the reference resolves only scripts; this narrows the type for the compiler.
        /* v8 ignore next -- @preserve */
        if (entry.address.kind !== "script")
          return yield* new ResourceReferenceError({
            code: "resource-not-found",
            message: `No script matches ${invocation.reference}.`,
            candidates: [],
          });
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
        Effect.map(scriptRunOutcome),
      ),
    ),
  view: scriptRunView,
});

/** `tack script history`: retained runs, newest first. */
const historyListCommand = implement(scriptHistoryList, {
  run: (invocation, { stateOptions }) =>
    withScriptFailures(
      listScriptHistory(stateOptions, { limit: invocation.limit, offset: invocation.offset }).pipe(
        Effect.map(historyListOutcome),
      ),
    ),
  view: historyListView,
});

/** `tack script history show`: one retained run record. */
const historyShowCommand = implement(scriptHistoryShow, {
  run: (invocation, { stateOptions }) =>
    withScriptFailures(
      showScriptHistory(stateOptions, invocation.runId).pipe(Effect.map(resultOutcome)),
    ),
  view: historyShowView,
});

/** `tack script history clear`: delete the retained run records with `--apply`. */
const historyClearCommand = implement(scriptHistoryClear, {
  run: (invocation, { stateOptions }) =>
    withScriptFailures(
      clearScriptHistory(stateOptions, invocation.apply).pipe(Effect.map(previewOutcome)),
    ),
  view: historyClearView,
});

/** The script commands, in the order of their specs. */
export const scriptCommands = [
  runCommand,
  showCommand,
  historyListCommand,
  historyShowCommand,
  historyClearCommand,
] as const;
