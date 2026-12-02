import type { Effect, Option, Schema } from "effect";
import type { AnySpec, InputOf, PayloadSchemas } from "./command.ts";
import type { failureClassifications } from "./failure.ts";

/**
 * The types a host gives every command implementation. The core is the host: it names where a run
 * reads state, what a run returns and how it fails, what a view reads and writes with.
 */
export type Host = {
  /** Where one run reads and writes state. */
  readonly stateOptions: unknown;
  /** What a successful or partial run returns. */
  readonly outcome: unknown;
  /** What the outcome builders the host hands a run make, which a run returns or wraps. */
  readonly built: unknown;
  /** How a run fails. */
  readonly failure: unknown;
  /** The services every run may use. */
  readonly services: unknown;
  /** The public envelope a view shows. */
  readonly envelope: unknown;
  /** How a view paints and wraps its text. */
  readonly style: unknown;
};

/**
 * The fields one slot's builder takes: the payload, without the `kind` literal that leads it, which
 * the builder adds from the schema.
 */
type SlotFields<Payload> = Payload extends {
  readonly fields: { readonly kind: Schema.Literal<string> };
}
  ? Omit<Schema.Schema.Type<Payload>, "kind">
  : Payload extends Schema.Top
    ? Schema.Schema.Type<Payload>
    : never;

/** The envelope slots a spec declares a schema for. */
type DeclaredSlot<P extends PayloadSchemas> = {
  readonly [Slot in keyof P]-?: undefined extends P[Slot] ? never : Slot;
}[keyof P];

/** One warning a run reports beside its payload. */
export type OutcomeWarning = {
  readonly code: string;
  readonly message: string;
  /** Public facts that let an operator act on the warning. */
  readonly details?: { readonly [key: string]: Schema.Json };
};

/**
 * What a run reports beside its payload: its warnings, whether they make it partial, and the
 * failure of a run that still reports its payload, such as a script run that ended with an error.
 */
export type OutcomeNotes = {
  readonly warnings?: ReadonlyArray<OutcomeWarning>;
  /** Whether a warning makes the run partial; absent, it does. */
  readonly partial?: boolean;
  readonly failure?: {
    readonly classification: (typeof failureClassifications)[number];
    readonly code: string;
    readonly message: string;
    readonly details?: { readonly [key: string]: Schema.Json };
  };
};

/**
 * One builder per slot the spec declares, and `report` for several slots at once, such as a
 * preview and its application. Without a warning or a failure, the run succeeds.
 */
export type OutcomeBuilders<P extends PayloadSchemas, Outcome> = {
  readonly [Slot in DeclaredSlot<P>]: (
    fields: SlotFields<P[Slot]>,
    notes?: OutcomeNotes,
  ) => Outcome;
} & {
  readonly report: (
    slots: { readonly [Slot in DeclaredSlot<P>]?: SlotFields<P[Slot]> },
    notes?: OutcomeNotes,
  ) => Outcome;
};

/** What one run of a command receives beside its request. */
export type CommandContext<S extends AnySpec, H extends Host> = {
  /** Where this run reads and writes state. */
  readonly stateOptions: H["stateOptions"];
  /** The outcome of each kinded slot of the spec, led by the slot's `kind`. */
  readonly outcome: OutcomeBuilders<S["payloads"], H["built"]>;
};

/** The slots of an envelope decoded with the schemas a spec declares; an undeclared slot is `never`. */
export type PayloadsOf<P extends PayloadSchemas> = {
  readonly [Slot in "result" | "plan" | "applied"]: Option.Option<
    P extends { readonly [K in Slot]: { readonly Type: infer A } } ? A : never
  >;
};

/**
 * The text view of a command. It declines a payload it cannot show, and the generic view shows it
 * instead. `details` is true under `--details`.
 */
export type CommandView<S extends AnySpec, H extends Host> = (
  envelope: H["envelope"],
  payloads: PayloadsOf<S["payloads"]>,
  style: H["style"],
  details: boolean,
) => string | undefined;

/**
 * A function type whose parameters are checked both ways, as a method's are, so a view of one
 * command's payloads fits a list of every command's views.
 */
type Bivariant<F extends (...parameters: never) => unknown> = {
  bivariance(...parameters: Parameters<F>): ReturnType<F>;
}["bivariance"];

/**
 * The implementation half of a CLI command: how it runs and how its outcome reads as text. Its
 * functions are methods, so a list of commands with different requests shares one type.
 */
export type CommandImplementation<S extends AnySpec, H extends Host> = {
  run(
    input: InputOf<S>,
    context: CommandContext<S, H>,
  ): Effect.Effect<H["outcome"], H["failure"], H["services"]>;
  /** The text view; absent, the generic view shows the payload. */
  readonly view?: Bivariant<CommandView<S, H>>;
  /**
   * Whether the run needs the operator home beyond locating default state, because it may address
   * the user target. Absent, it does not.
   */
  needsHome?(input: InputOf<S>): boolean;
  /** Set when the run owns interruption until its own output settles, as `script run` does. */
  readonly ownsInterruption?: true;
  /** Set when the run never reads Tack state, as `check` does. */
  readonly stateless?: true;
};

/** One command: its spec and its implementation. */
export type ImplementedCommand<S extends AnySpec, H extends Host> = {
  readonly spec: S;
  readonly implementation: CommandImplementation<S, H>;
};

/**
 * Pairs a spec with its implementation for one host. Pure, so an extension implements its commands
 * without the core: `implementFor<CoreHost>()(adapterEnable, { run, view })`.
 */
export const implementFor =
  <H extends Host>() =>
  <const S extends AnySpec>(
    spec: S,
    implementation: CommandImplementation<S, H>,
  ): ImplementedCommand<S, H> => ({ spec, implementation });
