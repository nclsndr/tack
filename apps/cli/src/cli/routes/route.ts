import {
  addressesUser,
  type AnySpec,
  type ExtensionHost,
  type ExtensionOutcome,
  type ExtensionSession,
  type ImplementedCommand,
  implementFor,
  type InputOf,
  type OutcomeBuilders,
} from "@tackup/definitions";
import { Effect, Path, Runtime, Schema, Stdio, Stream } from "effect";
import type { PlatformError } from "effect";
import type { Invocation } from "../commands/index.ts";
import type { StateOptions } from "../../services/state-store.ts";
import { asHostFailure, type HostFailure } from "../envelope/errors.ts";
import { outcomeBuildersOf } from "../envelope/outcomes.ts";
import type { PublicEnvelope, PublicOutcome } from "../envelope/public-outcome.ts";
import type { RouteServices } from "../envelope/route-services.ts";
import type { HumanView } from "../human/human-view.ts";
import type { Style } from "../human/style.ts";

/** Ends a fully rendered command with the stable process status chosen by its public envelope. */
export class PublicExit extends Schema.TaggedError<PublicExit>()("PublicExit", {
  exitCode: Schema.Literals([1, 2, 3, 130]),
}) {
  override readonly [Runtime.errorExitCode] = this.exitCode;
  override readonly [Runtime.errorReported] = true;
}

/**
 * A long-running operation, such as the reader: its outcome is rendered first, then `serve` runs
 * in the route's scope until the session ends and itself ends the process.
 */
export type ForegroundSession = {
  readonly outcome: PublicOutcome;
  readonly serve: Effect.Effect<never, PlatformError.PlatformError | PublicExit, Stdio.Stdio>;
};

/**
 * How the host runs one invocation kind. A stateless operation never reads Tack state, so the host
 * resolves no state location and no home for it; any other says whether it needs the home.
 */
export type Route<I extends Invocation> = {
  /** Set when the operation owns interruption until its own terminal output settles. */
  readonly ownsInterruption?: true;
  readonly run: (
    invocation: I,
    stateOptions: StateOptions,
  ) => Effect.Effect<PublicOutcome | ForegroundSession, HostFailure, RouteServices>;
} & (
  | { readonly stateless: true; readonly statelessFor?: never }
  | {
      readonly stateless?: never;
      /** Whether this invocation never reads state, such as a check whose targets are all paths. */
      readonly statelessFor?: (invocation: I) => boolean;
      /**
       * Whether the operator home is needed beyond locating default state, because the user
       * target may be selected. The host refuses an unknown home when this holds or when no state
       * directory is configured, and passes a known one either way.
       */
      readonly needsHome: (invocation: I) => boolean;
    }
);

/** The routes for a set of invocation tags, one per tag. */
export type RoutesFor<Tag extends Invocation["_tag"]> = {
  readonly [K in Tag]: Route<Extract<Invocation, { readonly _tag: K }>>;
};

/** The core as the host of the commands built with the command builder. */
type CoreHost = {
  readonly stateOptions: StateOptions;
  readonly outcome: PublicOutcome | ForegroundSession;
  readonly built: PublicOutcome;
  readonly failure: HostFailure;
  readonly services: RouteServices;
  readonly envelope: PublicEnvelope;
  readonly style: Style;
};

/** Pairs a core spec with its implementation: how it runs and its text view. */
export const implement = implementFor<CoreHost>();

/** One core command built with the command builder. */
type CoreCommand<S extends AnySpec = AnySpec> = ImplementedCommand<S, CoreHost>;

/** Reports why a foreground session stopped on stderr, then ends the process as a failure. */
const stopped = Effect.fnUntraced(function* (message: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.succeed(`${message}\n`).pipe(Stream.run(stdio.stderr()));
  return yield* new PublicExit({ exitCode: 1 });
});

/** An extension outcome as the core's own: only the core's outcome builders make one. */
const publicOutcomeOf = (outcome: ExtensionOutcome): PublicOutcome =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The brand hides the core's outcome from the extension; the core's builders made it.
  outcome as unknown as PublicOutcome;

/** The core's outcome of an extension run; a foreground session reports its stop on stderr. */
const coreOutcomeOf = (
  outcome: ExtensionOutcome | ExtensionSession,
): PublicOutcome | ForegroundSession =>
  "serve" in outcome
    ? {
        outcome: publicOutcomeOf(outcome.outcome),
        serve: outcome.serve.pipe(
          Effect.catchTag("SessionStopped", (stop) => stopped(stop.message)),
        ),
      }
    : publicOutcomeOf(outcome);

/**
 * One extension command as a core command: its run receives the core's outcome builders, its
 * outcome is the core's own, and what its host raised fails it as the core's own failure.
 */
export const fromExtension = <S extends AnySpec>({
  spec,
  implementation,
}: ImplementedCommand<S, ExtensionHost<RouteServices>>): CoreCommand<S> => ({
  spec,
  implementation: {
    ...implementation,
    run: (input, context) =>
      implementation
        .run(input, {
          stateOptions: context.stateOptions,
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- An extension outcome is the core's outcome, behind a brand only the core's builders make.
          outcome: context.outcome as unknown as OutcomeBuilders<S["payloads"], ExtensionOutcome>,
        })
        .pipe(Effect.mapError(asHostFailure), Effect.map(coreOutcomeOf)),
  },
});

/** The request a built command's implementation receives: its invocation without the tag. */
const inputOf = <S extends AnySpec>({ _tag: _routed, ...input }: Invocation): InputOf<S> =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The host routes an invocation to the command whose tag it carries, and that command's spec typed its fields.
  input as InputOf<S>;

/** The route of a built command: its implementation, given the spec's outcome builders. */
const routeOf = <S extends AnySpec>({
  spec,
  implementation,
}: CoreCommand<S>): Route<Invocation> => {
  const shared = {
    ...(implementation.ownsInterruption === true ? { ownsInterruption: true as const } : {}),
    run: (invocation: Invocation, stateOptions: StateOptions) =>
      implementation.run(inputOf<S>(invocation), {
        stateOptions,
        outcome: outcomeBuildersOf<S["payloads"]>(spec.payloads),
      }),
  };
  const { stateless } = implementation;
  return stateless === true
    ? { ...shared, stateless: true }
    : {
        ...shared,
        ...(stateless === undefined
          ? {}
          : { statelessFor: (invocation: Invocation) => stateless(inputOf<S>(invocation)) }),
        needsHome: (invocation) => "writes" in spec && addressesUser(spec, invocation),
      };
};

/** The routes of the built commands, by tag. */
export const routesOf = <const Commands extends ReadonlyArray<CoreCommand>>(commands: Commands) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each entry is `routeOf` its command, keyed by that command's tag.
  Object.fromEntries(commands.map((command) => [command.spec.tag, routeOf(command)])) as {
    readonly [Tag in Commands[number]["spec"]["tag"] & Invocation["_tag"]]: Route<Invocation>;
  };

/** The text views of the built commands that have one, by tag. */
export const viewsOf = <const Commands extends ReadonlyArray<CoreCommand>>(commands: Commands) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each entry is the view a command declares for its own tag's payloads.
  Object.fromEntries(
    commands.flatMap(({ spec, implementation }) =>
      implementation.view === undefined ? [] : [[spec.tag, implementation.view]],
    ),
  ) as { readonly [Tag in Commands[number]["spec"]["tag"] & Invocation["_tag"]]: HumanView<Tag> };

/** Resolves an omitted `--cwd` to the process working directory. */
export const cwdOrCurrent = Effect.fnUntraced(function* (cwd: string | undefined) {
  return cwd ?? (yield* Path.Path).resolve(".");
});
