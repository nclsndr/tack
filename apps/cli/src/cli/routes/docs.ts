import { Effect, Stdio, Stream } from "effect";
import {
  attachDocs,
  configureDocs,
  detachDocs,
  inspectDocs,
  resolveDocsTarget,
  resolveProjectDocs,
} from "../../features/docs/docs.ts";
import { requireReaderPayload } from "../../features/extensions/extensions.ts";
import { lookUpDocsIcons } from "../../features/reader/icon-lookup.ts";
import { holdReaderCache } from "../../features/reader/reader-cache.ts";
import { searchReader } from "../../features/reader/search.ts";
import { Reader } from "../../services/reader.ts";
import { resolveStateDirectory } from "../../services/state-store.ts";
import {
  docsAttach,
  docsConfigure,
  docsDetach,
  docsIcons,
  docsList,
  docsSearch,
  docsServe,
  docsTarget,
} from "@tackup/definitions";
import {
  appliedAs,
  docsIconsOutcome,
  docsListOutcome,
  docsSearchOutcome,
  resultAs,
} from "../envelope/outcomes.ts";
import { docsMutationViews } from "../human/docs-mutation-views.ts";
import { docsInspectionViews } from "../human/inspection-docs.ts";
import { docsIconsViews } from "../human/run-icons.ts";
import { readerViews } from "../human/run-reader.ts";
import { viewKit } from "../human/view-kit.ts";
import { interactiveAllowed, TerminalContext } from "../human/terminal-context.ts";
import { withDocsFailures } from "./docs-failure.ts";
import { implement, PublicExit, type ForegroundSession } from "./route.ts";

const { docsListView, docsTargetView } = docsInspectionViews(viewKit);
const { docsAttachView, docsConfigureView, docsDetachView } = docsMutationViews(viewKit);
const { docsIconsView } = docsIconsViews(viewKit);
const { readerSearchView, readerView } = readerViews(viewKit);

/** The project selector of a docs request: the selectors the operator passed. */
const docsSelector = (input: { readonly projectName?: string; readonly cwd?: string }) => ({
  ...(input.projectName === undefined ? {} : { projectName: input.projectName }),
  ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
});

/** Reports why a started reader stopped on stderr, then ends the process as a domain failure. */
const stopped = Effect.fnUntraced(function* (message: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.succeed(`${message}\n`).pipe(Stream.run(stdio.stderr()));
  return yield* new PublicExit({ exitCode: 1 });
});

/** `tack docs`: a project's attached docs. */
const listCommand = implement(docsList, {
  run: (input, { stateOptions }) =>
    withDocsFailures(
      inspectDocs(stateOptions, docsSelector(input)).pipe(Effect.map(docsListOutcome)),
    ),
  view: docsListView,
});

/** `tack docs attach`: attach a docs resource to a project. */
const attachCommand = implement(docsAttach, {
  run: (input, { stateOptions }) =>
    withDocsFailures(
      attachDocs(stateOptions, docsSelector(input), input.resource).pipe(
        Effect.map(appliedAs("docs-attach")),
      ),
    ),
  view: docsAttachView,
});

/** `tack docs detach`: detach a docs resource from a project. */
const detachCommand = implement(docsDetach, {
  run: (input, { stateOptions }) =>
    withDocsFailures(
      detachDocs(stateOptions, docsSelector(input), input.resource).pipe(
        Effect.map(appliedAs("docs-detach")),
      ),
    ),
  view: docsDetachView,
});

/** `tack docs search`: one-shot search of a project's attached documents. */
const searchCommand = implement(docsSearch, {
  run: (input, { stateOptions }) =>
    withDocsFailures(searchReader(stateOptions, input).pipe(Effect.map(docsSearchOutcome))),
  view: readerSearchView,
});

/** `tack docs icons`: the docs icon lookup, which reads no state. */
const iconsCommand = implement(docsIcons, {
  stateless: true,
  run: (input) => Effect.sync(() => docsIconsOutcome(lookUpDocsIcons(input.word))),
  view: docsIconsView,
});

/** `tack docs serve`: the local docs reader, in the foreground until interrupted. */
const serveCommand = implement(docsServe, {
  run: (input, { stateOptions }) =>
    withDocsFailures(
      Effect.gen(function* () {
        const project = yield* resolveProjectDocs(stateOptions, input);
        yield* requireReaderPayload();
        // Held before the reader starts, so it is released only once the reader has stopped.
        const cacheDirectory = yield* holdReaderCache(
          yield* resolveStateDirectory(stateOptions),
          project.project,
        );
        const reader = yield* Reader;
        const terminal = yield* TerminalContext;
        // The session ends with the route's scope, after the engine and before the cache is released.
        const session = yield* reader.start({
          input: project,
          ...(cacheDirectory === undefined ? {} : { cacheDirectory }),
          open: input.open ?? interactiveAllowed(terminal),
          ...(input.port === undefined ? {} : { port: input.port }),
        });
        return {
          outcome: resultAs("docs-serve")({ url: session.url, project: project.project }),
          // Startup success reports readiness; a later engine failure uses stderr and the exit.
          serve: session.closed.pipe(Effect.catch((error) => stopped(error.message))),
        } satisfies ForegroundSession;
      }),
    ),
  view: readerView,
});

/** `tack docs configure`: a project's mount directory and default writing resource. */
const configureCommand = implement(docsConfigure, {
  run: (input, { stateOptions }) =>
    withDocsFailures(
      configureDocs(stateOptions, docsSelector(input), {
        ...(input.destination === undefined ? {} : { destination: input.destination }),
        ...(input.defaultWritingResource === undefined
          ? {}
          : { defaultWritingResource: input.defaultWritingResource }),
        clearDefault: input.clearDefault,
      }).pipe(Effect.map(appliedAs("docs-configure"))),
    ),
  view: docsConfigureView,
});

/** `tack docs target`: the verified writing target of the default or a named resource. */
const targetCommand = implement(docsTarget, {
  run: (input, { stateOptions }) =>
    withDocsFailures(
      resolveDocsTarget(stateOptions, {
        ...docsSelector(input),
        ...(input.resource === undefined ? {} : { resource: input.resource }),
      }).pipe(Effect.map(resultAs("docs-target"))),
    ),
  view: docsTargetView,
});

/** The `docs` group, in the order the group lists its subcommands. */
export const docsCommands = [
  listCommand,
  attachCommand,
  detachCommand,
  searchCommand,
  iconsCommand,
  serveCommand,
  configureCommand,
  targetCommand,
] as const;
