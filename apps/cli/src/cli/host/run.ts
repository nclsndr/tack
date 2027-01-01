import { Context, Effect, Exit, FileSystem, Path, Predicate, Schema, Stdio, Stream } from "effect";
import { operatorHome } from "../../domain/setup/operator-home.ts";
import { canonicalHome } from "../../features/file-access.ts";
import { harnessesFoundIn } from "../../features/setup/machine-init.ts";
import { commandLine } from "../envelope/command-line.ts";
import {
  commandNameOf,
  isCommandName,
  type Invocation,
  parseInvocation,
  unknownCommandName,
} from "../commands/index.ts";
import { jsonRecordOf } from "../../domain/identity/portable.ts";
import {
  lineWithStateDirectory,
  stateDirectoryArgument,
  withStateDirectory,
} from "../../domain/hints/state-directory.ts";
import { hostStateOptions } from "./host-state-options.ts";
import { readEnabledExtensions } from "./enabled-extensions.ts";
import { EnabledExtensions } from "../commands/enabled-extensions.ts";
import { InvocationSnapshot, makeSnapshotCell } from "../../features/snapshot/command-snapshot.ts";
import { loadReferenceIndex } from "../human/reference-index.ts";
import { nextCommandsOf, renderHuman } from "../human/render.ts";
import { withCheckoutHint } from "../../features/projects/checkout.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import { makeStyle, type Style } from "../human/style.ts";
import type { ReferenceIndex } from "../../features/sources/resource-reference.ts";
import { Source } from "../../features/sources/source.ts";
import {
  colorEnabled,
  jsonRequestInArguments,
  resolveOutputFormat,
  TerminalContext,
  type OutputFormat,
  type TerminalContextShape,
} from "../human/terminal-context.ts";
import {
  makeStateNoticeCollector,
  stateAutoInitializes,
  type StateNotices,
  type StateObserver,
  type StateOptions,
} from "../../services/state-store.ts";
import { reportInternalCause, withDebugRerun } from "./debug-cause.ts";
import { HostConfigurationError, outcomeForError } from "../envelope/errors.ts";
import {
  createPublicEnvelope,
  envelopeFromExit,
  exitCodeForEnvelope,
  PublicEnvelopeSchema,
  renderPublicEnvelope,
  type PublicEnvelope,
} from "../envelope/public-outcome.ts";
import { assembled, PublicExit, type Route } from "../routes/index.ts";
import { loadExtension } from "../envelope/loaded-extensions.ts";
import { commandOwnerOf } from "../commands/command-specs.ts";
import { extensionIds } from "@tackup/definitions";
import type { HumanViews } from "../human/human-view.ts";
import { ExtensionModules } from "../../services/extension-modules.ts";
import { ExtensionContributions } from "../../features/slots/extension-slots.ts";

const redactedCommandName = (candidate: unknown) =>
  Predicate.isObject(candidate) && isCommandName(candidate["command"])
    ? candidate["command"]
    : unknownCommandName;

/**
 * Validates the public boundary before output and redacts malformed host values. A redacted
 * envelope keeps the candidate's command name only when it names a known operation.
 */
export const validatePublicEnvelope = (candidate: unknown) =>
  Schema.decodeUnknownEffect(PublicEnvelopeSchema)(candidate).pipe(
    Effect.catch(() =>
      Effect.succeed(
        createPublicEnvelope(redactedCommandName(candidate), {
          classification: "internal",
          diagnostics: [
            {
              code: "internal-error",
              message: "An unexpected internal error occurred.",
              severity: "error",
            },
          ],
        }),
      ),
    ),
  );

/** The state options of a route that reads state, with the home when its invocation needs it. */
const resolveStateOptions = Effect.fnUntraced(function* (
  needsHome: boolean,
  stateDirectory: string | undefined,
  observer: StateObserver,
) {
  const options = yield* hostStateOptions(stateDirectory, needsHome);
  const home = options.homeDirectory;
  if (home === undefined || stateAutoInitializes(options) === false)
    return { ...options, observer } satisfies StateOptions;
  // A state the first mutation initializes enables the harnesses found in the home, as init does.
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const initialAdapters = harnessesFoundIn(home).pipe(
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provideService(Path.Path, path),
  );
  return { ...options, observer, initialAdapters } satisfies StateOptions;
});

/** The notice of a state this invocation initialized, naming the adapters it enabled. */
const stateInitializedNotice = ({
  stateDirectory,
  enabledAdapters,
}: NonNullable<StateNotices["initialized"]>) => ({
  code: "state-initialized",
  severity: "info" as const,
  message:
    enabledAdapters === undefined
      ? `Initialized Tack state at ${stateDirectory}.`
      : enabledAdapters.length === 0
        ? `Initialized Tack state at ${stateDirectory}. No agent harness folder was found in this home, so no adapter is enabled: run \`${commandLine("init")} --adapter <adapter>\` to enable one.`
        : `Initialized Tack state at ${stateDirectory} and enabled the adapters of the agent harnesses found in this home: ${enabledAdapters.join(", ")}. \`${commandLine("init")}\` also links the built-in skills.`,
  details: {
    stateDirectory,
    ...(enabledAdapters === undefined ? {} : { enabledAdapters: [...enabledAdapters] }),
  },
});

type Output = {
  readonly format: OutputFormat;
  readonly terminal: TerminalContextShape;
  /** True under `--details`: views show every row they would otherwise cap. */
  readonly details: boolean;
  /** Where the invocation read its state; absent when it ran without state. */
  readonly stateOptions?: StateOptions;
  /** The directory `--state-dir` named, known even when the rest of the command does not parse. */
  readonly stateDirectory: string | undefined;
  /** The text view of every invocation of the core and the loaded extensions. */
  readonly views: HumanViews;
};

const isArgv = Schema.is(Schema.Array(Schema.String));

/**
 * The details of a diagnostic, whose `next` is the command that settles it as an argv or a line,
 * with the `--state-dir` of the run in that command.
 */
const detailsWithStateDirectory = (
  details: Schema.Json,
  stateDirectory: string | undefined,
): Schema.Json => {
  const record = jsonRecordOf(details);
  const next = record?.["next"];
  if (isArgv(next)) return { ...record, next: [...withStateDirectory(next, stateDirectory)] };
  return typeof next === "string"
    ? { ...record, next: lineWithStateDirectory(next, stateDirectory) }
    : details;
};

const render = Effect.fnUntraced(function* (outcome: PublicEnvelope, output: Output) {
  const { stateDirectory } = output;
  const envelope = {
    ...outcome,
    diagnostics: outcome.diagnostics.map((diagnostic) =>
      diagnostic.details === undefined
        ? diagnostic
        : {
            ...diagnostic,
            details: detailsWithStateDirectory(diagnostic.details, stateDirectory),
          },
    ),
  };
  const stdio = yield* Stdio.Stdio;
  const homeDirectory = operatorHome(output.terminal.environment);
  const resolvedHome = yield* canonicalHome(homeDirectory);
  const styleWith = (references: ReferenceIndex | undefined) =>
    makeStyle({
      color: output.format !== "json" && colorEnabled(output.terminal),
      homeDirectory,
      canonicalHome: resolvedHome,
      width: output.terminal.columns,
      stateDirectory,
      ...(references === undefined ? {} : { references }),
    });
  const loadReferences = () =>
    output.stateOptions === undefined
      ? Effect.succeed(undefined)
      : loadReferenceIndex(envelope, output.stateOptions);
  if (output.format !== "json") {
    const text = renderHuman(envelope, styleWith(yield* loadReferences()), output.views, {
      details: output.details,
    });
    yield* Stream.succeed(text).pipe(Stream.run(stdio.stdout()));
    return;
  }
  // `next` lists the commands the text view would show. Reading the catalog for their labels
  // costs a state read, so it happens only when a command names a resource.
  const unlabeled = styleWith(undefined);
  let namesResource = false;
  const probe: Style = {
    ...unlabeled,
    reference: (address) => {
      namesResource = true;
      return unlabeled.reference(address);
    },
    source: (registrationId) => {
      namesResource = true;
      return unlabeled.source(registrationId);
    },
  };
  const firstTry = nextCommandsOf(envelope, probe, output.views);
  const next = namesResource
    ? nextCommandsOf(envelope, styleWith(yield* loadReferences()), output.views)
    : firstTry;
  const text = `${renderPublicEnvelope({ ...envelope, next })}\n`;
  yield* Stream.succeed(text).pipe(Stream.run(stdio.stdout()));
});

/** The routes and views of the core's own commands. */
const coreCommandsAssembled = assembled([]);

/** The route for one tag, its invocation type tied to that tag. */
const routeFor = <K extends Invocation["_tag"]>(
  routes: ReturnType<typeof assembled>["routes"],
  tag: K,
): Route<Extract<Invocation, { readonly _tag: K }>> => routes[tag];

/** Runs one invocation through the shared host boundary. */
export const runCli = Effect.fnUntraced(function* () {
  // One snapshot cell and one notice collector serve the whole invocation: the command and the
  // rendering share one decoded document, and a write outdates it.
  const snapshotCell = makeSnapshotCell();
  const noticeCollector = makeStateNoticeCollector(snapshotCell.invalidate);
  // The grammar, help and completion hold the commands of the extensions enabled on this machine.
  const enabled = yield* readEnabledExtensions(yield* (yield* Stdio.Stdio).args);
  // An extension's slots load with its package, the first time a command calls one it fills.
  const modules = yield* ExtensionModules;
  const contributions = extensionIds.map((id) => ({
    id,
    load: loadExtension(id).pipe(
      Effect.map((extension) => extension.slots),
      Effect.provideService(ExtensionModules, modules),
    ),
  }));
  // One scope holds the command and its rendering: what a command hands over, such as a review it
  // claimed, is settled by whether its output reached the caller.
  const run = Effect.uninterruptibleMask((restore) =>
    Effect.scoped(
      Effect.gen(function* () {
        const stdio = yield* Stdio.Stdio;
        const args = yield* stdio.args;
        const terminal = yield* TerminalContext;
        let output: Output = {
          format: resolveOutputFormat(jsonRequestInArguments(args)).format,
          terminal,
          details: false,
          stateDirectory: stateDirectoryArgument(args),
          views: coreCommandsAssembled.views,
        };
        const envelope = yield* parseInvocation(args).pipe(
          Effect.matchEffect({
            onFailure: (error) =>
              Effect.succeed(createPublicEnvelope(error.command, outcomeForError(error))),
            onSuccess: ({ invocation, stateDirectory }) =>
              Effect.gen(function* () {
                output = {
                  ...output,
                  details: "details" in invocation && invocation.details === true,
                };
                const tag = invocation._tag;
                const command = commandNameOf(tag);
                // A command of an extension loads the extension, with its routes and views.
                const owner = commandOwnerOf(tag);
                const { routes, views } =
                  owner === "core"
                    ? coreCommandsAssembled
                    : assembled([yield* loadExtension(owner)]);
                output = { ...output, views };
                const route: Route<Invocation> = routeFor(routes, tag);
                // A check whose every target is a path is stateless, while one by label reads state.
                const readsState =
                  route.stateless !== true && route.statelessFor?.(invocation) !== true;
                const stateOptions: Effect.Effect<
                  StateOptions,
                  HostConfigurationError,
                  FileSystem.FileSystem | Path.Path
                > =
                  route.stateless === true || readsState === false
                    ? Effect.succeed({})
                    : resolveStateOptions(
                        route.needsHome(invocation),
                        stateDirectory,
                        noticeCollector.sink,
                      );
                const operation = stateOptions.pipe(
                  Effect.tap((options) => {
                    if (readsState === false) return Effect.void;
                    output = { ...output, stateOptions: options };
                    // A run whose built-in copy cannot be made stops here, before it writes anything.
                    return Effect.flatMap(Source, ({ builtInSources }) => builtInSources);
                  }),
                  Effect.flatMap((options) =>
                    route.run(invocation, options).pipe(
                      // A bare selection that found no root names what makes it selectable.
                      Effect.catchTag("TargetSelectionError", (error) =>
                        readInvocationSnapshot(options).pipe(
                          Effect.flatMap(({ state }) => withCheckoutHint(state, error)),
                          Effect.flatMap(Effect.fail),
                        ),
                      ),
                    ),
                  ),
                );
                const exit = yield* Effect.exit(
                  route.ownsInterruption === true ? operation : restore(operation),
                );
                if (Exit.isSuccess(exit) && "serve" in exit.value) {
                  yield* render(
                    yield* validatePublicEnvelope(
                      createPublicEnvelope(command, exit.value.outcome),
                    ),
                    output,
                  );
                  return yield* restore(exit.value.serve);
                }
                const routeEnvelope = envelopeFromExit(command, exit, {
                  onFailure: (error) => outcomeForError(error, args),
                  onSuccess: (value) => ("serve" in value ? value.outcome : value),
                });
                if (Exit.isFailure(exit) && routeEnvelope.classification === "internal")
                  yield* reportInternalCause(exit.cause);
                return routeEnvelope;
              }),
          }),
        );

        const { initialized } = noticeCollector.collected();
        const withNotices = {
          ...envelope,
          diagnostics: [
            ...envelope.diagnostics,
            ...(initialized === undefined ? [] : [stateInitializedNotice(initialized)]),
          ],
        };
        const validatedEnvelope = withDebugRerun(yield* validatePublicEnvelope(withNotices), args);
        yield* render(validatedEnvelope, output);
        const exitCode = exitCodeForEnvelope(validatedEnvelope);
        if (exitCode !== 0) {
          return yield* new PublicExit({ exitCode });
        }
        return undefined;
      }),
    ),
  ).pipe(
    Effect.provideService(InvocationSnapshot, snapshotCell),
    Effect.provideService(EnabledExtensions, enabled),
    Effect.provideService(ExtensionContributions, contributions),
  );
  // The run's own services win, so a host can replace one of an extension's.
  return yield* Effect.updateContext(run, (context: Context.Context<Effect.Services<typeof run>>) =>
    Context.merge(modules.services, context),
  );
});
