import { Effect } from "effect";
import { InvocationError } from "../commands/index.ts";
import type { Namespace } from "../../domain/choices/choice-schema.ts";
import { operatorHome } from "../../domain/setup/operator-home.ts";
import { makeExplorerEditor, loadExplorer } from "../explorer/editor.ts";
import { frameWidth } from "../explorer/frame.ts";
import { initialExplorerState } from "../explorer/model.ts";
import { makeExplorerDestinations } from "../explorer/profile-editor.ts";
import { runExplorer } from "../explorer/session.ts";
import { referencesOf } from "../human/catalog.ts";
import { makeStyle, withReferences } from "../human/style.ts";
import {
  colorEnabled,
  interactiveAllowed,
  TerminalContext,
  type TerminalContextShape,
} from "../human/terminal-context.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { ExplorerInterruptedError } from "../envelope/errors.ts";
import { canonicalHome } from "../../features/file-access.ts";
import { resolveContainingRoot } from "../../features/projects/project.ts";
import { readInvocationSnapshot } from "../../features/snapshot/command-snapshot.ts";
import type { RouteServices } from "../envelope/route-services.ts";
import { explore } from "../commands/explore.ts";
import { renderExplore } from "../human/explore.ts";
import { cwdOrCurrent, implement } from "./route.ts";
/** The project whose registered root contains the working directory, if one does. */
const containingProject = Effect.fnUntraced(function* (stateOptions: StateOptions, cwd: string) {
  const { state } = yield* readInvocationSnapshot(stateOptions);
  const { containing } = yield* resolveContainingRoot(state, cwd);
  return containing === undefined
    ? undefined
    : ({ _tag: "project", projectName: containing.projectName } satisfies Namespace);
});

/**
 * How the explorer writes its text in `terminal`: every line wraps to the width of a frame.
 * `resolvedHome` is the home folder with its symbolic links resolved.
 */
export const explorerStyle = (terminal: TerminalContextShape, resolvedHome: string | undefined) =>
  makeStyle({
    color: colorEnabled(terminal),
    homeDirectory: operatorHome(terminal.environment),
    canonicalHome: resolvedHome,
    width: frameWidth(terminal.columns),
  });

/**
 * The explorer, available only to an operator at an interactive terminal. It opens `destination`,
 * or else the project that contains `cwd`, and stages choices and docs attachments for it. With
 * neither, it opens on the destination chooser and only reads until one is chosen.
 */
export const exploreSelection = Effect.fn("explore.exploreSelection")(function* (
  stateOptions: StateOptions,
  options: { readonly destination?: Namespace; readonly cwd: string },
) {
  const terminal = yield* TerminalContext;
  if (!interactiveAllowed(terminal))
    return yield* new InvocationError({
      code: "terminal-required",
      command: "explore",
      message:
        "tack explore requires an interactive terminal. Agents should use tack catalog, tack pick or tack status.",
    });
  const plain = explorerStyle(terminal, yield* canonicalHome(operatorHome(terminal.environment)));
  const edit = options.destination ?? (yield* containingProject(stateOptions, options.cwd));
  const { report, entries, fixedBy, profiles } = yield* loadExplorer(stateOptions, plain, edit);
  // Every screen names a resource by its shortest reference in the catalog it browses.
  const style = withReferences(plain, referencesOf(report));
  const heading = `Tack explorer  ${report.resources.length} resources · ${report.issues.length} issues`;
  const context = yield* Effect.context<RouteServices>();
  const destinations = yield* makeExplorerDestinations({
    stateOptions,
    style,
    cwd: options.cwd,
    context,
  });
  const editor =
    edit === undefined
      ? undefined
      : makeExplorerEditor({ stateOptions, namespace: edit, style, cwd: options.cwd, context });
  const session = yield* runExplorer(
    {
      ...initialExplorerState(heading, entries, edit, fixedBy, profiles),
      destinations: destinations.options,
      // Without a destination the window opens on the chooser; Esc keeps it read-only.
      ...(edit === undefined ? { destinationMenu: { phase: "choose", cursor: 0 } } : {}),
    },
    style,
    undefined,
    editor,
    destinations,
  );
  if (session.interrupted)
    return yield* new ExplorerInterruptedError({
      code: "interrupted",
      message: "The command was interrupted.",
    });
  return undefined;
});

/** `tack explore`: the interactive explorer; every session can choose the user destination inside the window. */
export const exploreCommand = implement(explore, {
  view: renderExplore,
  run: (invocation, { stateOptions, outcome }) =>
    cwdOrCurrent(undefined).pipe(
      Effect.flatMap((cwd) =>
        exploreSelection(stateOptions, {
          cwd,
          ...(invocation.destination === undefined ? {} : { destination: invocation.destination }),
        }),
      ),
      Effect.as(outcome.result({})),
    ),
});
