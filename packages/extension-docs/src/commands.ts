import { Effect, type FileSystem, Option, type Path, type Scope, Stdio, Stream } from "effect";
import {
  attachDocs,
  configureDocs,
  detachDocs,
  inspectDocs,
  resolveDocsTarget,
  resolveProjectDocs,
} from "./docs.ts";
import { unavailableDocsMessage } from "./docs-availability.ts";
import { lookUpDocsIcons } from "./reader/icon-lookup.ts";
import { namedPageRoute } from "./reader/pages.ts";
import { holdReaderCache } from "./reader/reader-cache.ts";
import { reviewDirectory, waitForReview } from "./reader/reviews.ts";
import { searchReader } from "./reader/search.ts";
import { Reader } from "./services/reader.ts";
import type { ReaderCorpus } from "./services/reader-corpus.ts";
import {
  docsAttach,
  docsConfigure,
  docsDetach,
  DocsHost,
  docsIcons,
  docsList,
  docsReviewWait,
  docsSearch,
  docsServe,
  docsTarget,
  type ExtensionHost,
  type ExtensionSession,
  implementFor,
  type DocsIconLookup,
  type DocsList,
  type OutcomeBuilders,
  type ReaderSearch,
  SessionStopped,
  type ViewKit,
} from "@tackup/definitions";
import { docsMutationViews } from "./views/mutation-views.ts";
import { docsInspectionViews } from "./views/inspection-views.ts";
import { docsIconsViews } from "./views/icons-view.ts";
import { reviewViews } from "./views/review-views.ts";
import { readerViews } from "./views/reader-views.ts";
import { readerUnavailable, withDocsFailures } from "./failure.ts";

/** The services a docs command uses, which the core provides. */
export type DocsServices =
  | DocsHost
  | FileSystem.FileSystem
  | Path.Path
  | Reader
  | ReaderCorpus
  | Scope.Scope
  | Stdio.Stdio;

/** Pairs a docs spec with its implementation, for the core as the docs extension's host. */
const implement = implementFor<ExtensionHost<DocsServices>>();

/** The project selector of a docs request: the selectors the operator passed. */
const docsSelector = (input: { readonly projectName?: string; readonly cwd?: string }) => ({
  ...(input.projectName === undefined ? {} : { projectName: input.projectName }),
  ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
});

/** Warns that a project's docs setup is empty, naming the next step. */
const setupWarning = (setup: { readonly message: string; readonly next: string }) => ({
  code: "docs-setup-incomplete",
  details: { next: setup.next },
  message: `${setup.message} Next: ${setup.next}`,
});

/** `tack docs`: a project's attached docs, partial when its setup is empty or a part is unavailable. */
export const docsListOutcome = <Built>(
  outcome: OutcomeBuilders<typeof docsList.payloads, Built>,
  docs: DocsList,
) =>
  outcome.result(docs, {
    warnings: [
      ...(docs.setup === undefined ? [] : [setupWarning(docs.setup)]),
      ...(docs.issues.length === 0
        ? []
        : [
            {
              code: "docs-partial",
              details: { issues: docs.issues.length },
              message: unavailableDocsMessage(docs),
            },
          ]),
    ],
  });

/** `tack docs search`: the hits, partial when the setup is empty or a part did not load. */
export const docsSearchOutcome = <Built>(
  outcome: OutcomeBuilders<typeof docsSearch.payloads, Built>,
  search: ReaderSearch,
) =>
  outcome.result(search, {
    warnings:
      search.complete === true
        ? []
        : search.setup === undefined
          ? [
              {
                code: "reader-incomplete",
                message:
                  "Some attached docs resources or documents are unavailable; search covers everything that loaded.",
              },
            ]
          : [setupWarning(search.setup)],
  });

/** `tack docs icons`: the matching icons; no match only warns. */
export const docsIconsOutcome = <Built>(
  outcome: OutcomeBuilders<typeof docsIcons.payloads, Built>,
  lookup: DocsIconLookup,
) =>
  outcome.result(lookup, {
    warnings:
      lookup.count === 0 && lookup.query !== undefined
        ? [
            {
              code: "docs-icons-none",
              message: `No docs icon matches "${lookup.query}". Names say what an icon draws, so search for that (flask, not research), or run \`tack docs icons\` without a word to list them all.`,
            },
          ]
        : [],
    partial: false,
  });

/** The docs commands, with their text views over the core's view kit. */
export const docsCommands = (kit: ViewKit) => {
  const { docsListView, docsTargetView } = docsInspectionViews(kit);
  const { docsAttachView, docsConfigureView, docsDetachView } = docsMutationViews(kit);
  const { docsIconsView } = docsIconsViews(kit);
  const { readerSearchView, readerView, reviewSavedLine } = readerViews(kit);

  const { docsReviewWaitView } = reviewViews(kit);

  /** `tack docs`: a project's attached docs. */
  const listCommand = implement(docsList, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        inspectDocs(stateOptions, docsSelector(input)).pipe(
          Effect.map((docs) => docsListOutcome(outcome, docs)),
        ),
      ),
    view: docsListView,
  });

  /** `tack docs attach`: attach a docs resource to a project. */
  const attachCommand = implement(docsAttach, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        attachDocs(stateOptions, docsSelector(input), input.resource).pipe(
          Effect.map((settings) => outcome.applied(settings)),
        ),
      ),
    view: docsAttachView,
  });

  /** `tack docs detach`: detach a docs resource from a project. */
  const detachCommand = implement(docsDetach, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        detachDocs(stateOptions, docsSelector(input), input.resource).pipe(
          Effect.map((settings) => outcome.applied(settings)),
        ),
      ),
    view: docsDetachView,
  });

  /** `tack docs search`: one-shot search of a project's attached documents. */
  const searchCommand = implement(docsSearch, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        searchReader(stateOptions, input).pipe(
          Effect.map((search) => docsSearchOutcome(outcome, search)),
        ),
      ),
    view: readerSearchView,
  });

  /** `tack docs icons`: the docs icon lookup, which reads no state. */
  const iconsCommand = implement(docsIcons, {
    stateless: true,
    run: (input, { outcome }) =>
      Effect.sync(() => docsIconsOutcome(outcome, lookUpDocsIcons(input.word))),
    view: docsIconsView,
  });

  /** `tack docs serve`: the local docs reader, in the foreground until interrupted. */
  const serveCommand = implement(docsServe, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        Effect.gen(function* () {
          const host = yield* DocsHost;
          const project = yield* resolveProjectDocs(stateOptions, input);
          const refusal = yield* host.payloadRefusal("tack docs serve");
          if (refusal !== undefined) return yield* readerUnavailable(refusal);
          // A page that names none fails here, before the reader starts.
          const route =
            input.page === undefined
              ? undefined
              : yield* namedPageRoute(stateOptions, project, input.page, input.cwd ?? ".");
          // Held before the reader starts, so it is released only once the reader has stopped.
          const stateDirectory = yield* host.stateDirectory(stateOptions);
          const cacheDirectory = yield* holdReaderCache(stateDirectory, project.project);
          const reader = yield* Reader;
          // The session ends with the route's scope, after the engine and before the cache is released.
          const session = yield* reader.start({
            input: project,
            ...(cacheDirectory === undefined ? {} : { cacheDirectory }),
            reviewDirectory: reviewDirectory(stateDirectory, project.project.name),
            open: input.open ?? (yield* host.interactive()),
            ...(input.port === undefined ? {} : { port: input.port }),
            ...(route === undefined ? {} : { openPath: route }),
          });
          const stdio = yield* Stdio.Stdio;
          yield* session.reviews.pipe(
            Stream.map((saved) => reviewSavedLine(saved, project.project.name)),
            Stream.run(stdio.stderr()),
            Effect.ignore,
            Effect.forkScoped,
          );
          return {
            outcome: outcome.result({
              url: session.url,
              ...(route === undefined ? {} : { page: `${session.url}${route}` }),
              project: project.project,
            }),
            // Startup success reports readiness; a later engine failure uses stderr and the exit.
            serve: session.closed.pipe(
              Effect.catch((error) => Effect.fail(new SessionStopped({ message: error.message }))),
            ),
          } satisfies ExtensionSession;
        }),
      ),
    view: readerView,
  });

  /** `tack docs configure`: a project's mount directory and default writing resource. */
  const configureCommand = implement(docsConfigure, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        configureDocs(stateOptions, docsSelector(input), {
          ...(input.destination === undefined ? {} : { destination: input.destination }),
          ...(input.defaultWritingResource === undefined
            ? {}
            : { defaultWritingResource: input.defaultWritingResource }),
          clearDefault: input.clearDefault,
        }).pipe(Effect.map((settings) => outcome.applied(settings))),
      ),
    view: docsConfigureView,
  });

  /** `tack docs target`: the verified writing target of the default or a named resource. */
  const targetCommand = implement(docsTarget, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        resolveDocsTarget(stateOptions, {
          ...docsSelector(input),
          ...(input.resource === undefined ? {} : { resource: input.resource }),
        }).pipe(Effect.map((target) => outcome.result(target))),
      ),
    view: docsTargetView,
  });

  /** `tack docs review wait`: the next review a person sends, marked received. */
  const reviewWaitCommand = implement(docsReviewWait, {
    run: (input, { stateOptions, outcome }) =>
      withDocsFailures(
        waitForReview(stateOptions, input).pipe(
          Effect.map(({ project, batch, unreadable }) =>
            outcome.applied(
              {
                status: Option.isSome(batch) ? "received" : "timed-out",
                project,
                ...(input.page === undefined ? {} : { page: input.page }),
                ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
                ...(input.timeoutSeconds === undefined ? {} : { timeout: input.timeoutSeconds }),
                ...(Option.isSome(batch) ? { batch: batch.value } : {}),
              },
              {
                partial: false,
                warnings: unreadable.map((path) => ({
                  code: "docs-review-unreadable",
                  message: `${path} is not a review this Tack can read, and was left: another Tack version wrote it, or it changed. Move it away, or upgrade Tack.`,
                })),
              },
            ),
          ),
        ),
      ),
    view: docsReviewWaitView,
  });

  /** The `docs` group, in the order the group lists its subcommands. */
  return [
    listCommand,
    attachCommand,
    detachCommand,
    searchCommand,
    iconsCommand,
    serveCommand,
    configureCommand,
    targetCommand,
    reviewWaitCommand,
  ] as const;
};
